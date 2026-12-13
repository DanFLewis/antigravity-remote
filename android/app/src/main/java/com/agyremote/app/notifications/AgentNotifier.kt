package com.agyremote.app.notifications

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.agyremote.app.MainActivity
import com.agyremote.app.R

class AgentNotifier(private val context: Context) {

    init {
        createChannels()
    }

    private fun createChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            val approvalChannel = NotificationChannel(
                CHANNEL_APPROVAL,
                "Agent Approvals",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Alerts when Antigravity Desktop pauses for command or file approval."
            }

            val completionChannel = NotificationChannel(
                CHANNEL_COMPLETION,
                "Agent Completions",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Alerts when a desktop Antigravity task completes."
            }

            manager.createNotificationChannel(approvalChannel)
            manager.createNotificationChannel(completionChannel)
        }
    }

    fun notifyApprovalRequired(conversationId: String, title: String, body: String) {
        postNotification(
            channelId = CHANNEL_APPROVAL,
            notificationId = conversationId.hashCode(),
            title = title,
            body = body,
            conversationId = conversationId,
            priority = NotificationCompat.PRIORITY_HIGH
        )
    }

    fun notifyTurnCompleted(conversationId: String, title: String, body: String) {
        postNotification(
            channelId = CHANNEL_COMPLETION,
            notificationId = conversationId.hashCode() + 1,
            title = title,
            body = body,
            conversationId = conversationId,
            priority = NotificationCompat.PRIORITY_DEFAULT
        )
    }

    private fun postNotification(
        channelId: String,
        notificationId: Int,
        title: String,
        body: String,
        conversationId: String,
        priority: Int
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_CONVERSATION_ID, conversationId)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            notificationId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_antigravity_notification)
            .setColor(0xFF8AB4F8.toInt())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(priority)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(context).notify(notificationId, notification)
    }

    companion object {
        private const val CHANNEL_APPROVAL = "agy_approval_channel"
        private const val CHANNEL_COMPLETION = "agy_completion_channel"
        const val EXTRA_CONVERSATION_ID = "conversation_id"
    }
}
