import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUSH_STORE_PATH = path.resolve(__dirname, '..', '.bridge-push.json');

export interface PushSubscriptionRecord {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt?: string;
}

interface PushStoreFile {
  subject: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  subscriptions: PushSubscriptionRecord[];
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  conversationId?: string;
  urgent?: boolean;
}

export class WebPushManager {
  private store: PushStoreFile;

  constructor() {
    this.store = this.loadOrCreateStore();
    setVapidDetails(
      this.store.subject,
      this.store.vapidPublicKey,
      this.store.vapidPrivateKey
    );
  }

  private loadOrCreateStore(): PushStoreFile {
    const defaultSubject =
      process.env.PUSH_SUBJECT?.trim() || 'mailto:antigravity-remote@localhost';

    try {
      if (fs.existsSync(PUSH_STORE_PATH)) {
        const raw = JSON.parse(fs.readFileSync(PUSH_STORE_PATH, 'utf8')) as Partial<PushStoreFile>;
        if (raw.vapidPublicKey && raw.vapidPrivateKey) {
          return {
            subject: process.env.PUSH_SUBJECT?.trim() || raw.subject || defaultSubject,
            vapidPublicKey: raw.vapidPublicKey,
            vapidPrivateKey: raw.vapidPrivateKey,
            subscriptions: Array.isArray(raw.subscriptions) ? raw.subscriptions : [],
          };
        }
      }
    } catch {
      // Regenerate store if corrupted
    }

    const keys = generateVAPIDKeys();
    const created: PushStoreFile = {
      subject: defaultSubject,
      vapidPublicKey: keys.publicKey,
      vapidPrivateKey: keys.privateKey,
      subscriptions: [],
    };
    this.persist(created);
    return created;
  }

  private persist(store: PushStoreFile = this.store): void {
    try {
      fs.writeFileSync(PUSH_STORE_PATH, JSON.stringify(store, null, 2), { mode: 0o600 });
    } catch {
      // Ignore permission errors on exotic filesystems
    }
  }

  getPublicInfo(): { supported: boolean; publicKey: string; subscriptionCount: number } {
    return {
      supported: true,
      publicKey: this.store.vapidPublicKey,
      subscriptionCount: this.store.subscriptions.length,
    };
  }

  subscribe(sub: PushSubscriptionRecord): { ok: true; subscriptionCount: number } {
    const endpoint = sub.endpoint?.trim();
    const p256dh = sub.keys?.p256dh?.trim();
    const auth = sub.keys?.auth?.trim();
    if (!endpoint || !p256dh || !auth) {
      throw new Error('Invalid push subscription: endpoint and keys.p256dh/auth are required.');
    }

    const normalized: PushSubscriptionRecord = {
      endpoint,
      expirationTime: sub.expirationTime ?? null,
      keys: { p256dh, auth },
      userAgent: sub.userAgent,
      createdAt: new Date().toISOString(),
    };

    const existingIdx = this.store.subscriptions.findIndex((s) => s.endpoint === endpoint);
    if (existingIdx >= 0) {
      this.store.subscriptions[existingIdx] = normalized;
    } else {
      this.store.subscriptions.push(normalized);
    }
    this.persist();

    return { ok: true, subscriptionCount: this.store.subscriptions.length };
  }

  unsubscribe(endpoint: string): { ok: true; subscriptionCount: number } {
    const trimmed = endpoint.trim();
    if (trimmed) {
      this.store.subscriptions = this.store.subscriptions.filter((s) => s.endpoint !== trimmed);
      this.persist();
    }
    return { ok: true, subscriptionCount: this.store.subscriptions.length };
  }

  async notifyAll(
    payload: PushNotificationPayload
  ): Promise<{ sent: number; failed: number; pruned: number }> {
    if (this.store.subscriptions.length === 0) {
      return { sent: 0, failed: 0, pruned: 0 };
    }

    const encoded = JSON.stringify({
      title: payload.title,
      body: payload.body,
      tag: payload.tag ?? 'antigravity-remote',
      conversationId: payload.conversationId ?? null,
      urgent: Boolean(payload.urgent),
      timestamp: new Date().toISOString(),
    });

    const staleEndpoints = new Set<string>();
    let sent = 0;
    let failed = 0;

    await Promise.all(
      this.store.subscriptions.map(async (sub) => {
        try {
          await sendNotification(
            {
              endpoint: sub.endpoint,
              expirationTime: sub.expirationTime ?? null,
              keys: sub.keys,
            },
            encoded,
            {
              TTL: 300,
              urgency: payload.urgent ? 'high' : 'normal',
            }
          );
          sent += 1;
        } catch (err) {
          failed += 1;
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            staleEndpoints.add(sub.endpoint);
          }
        }
      })
    );

    if (staleEndpoints.size > 0) {
      this.store.subscriptions = this.store.subscriptions.filter(
        (s) => !staleEndpoints.has(s.endpoint)
      );
      this.persist();
    }

    return { sent, failed, pruned: staleEndpoints.size };
  }
}
