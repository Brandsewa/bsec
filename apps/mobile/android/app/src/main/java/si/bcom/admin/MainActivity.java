package si.bcom.admin;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import androidx.core.graphics.Insets;

public class MainActivity extends BridgeActivity {

    /** Must match the channel_id the server sends (packages/domain/src/notifications/fcm.ts). */
    static final String ORDERS_CHANNEL = "orders";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BsecNativePlugin.class);
        super.onCreate(savedInstanceState);
        createOrdersChannel();
        keepClearOfSystemBars();
    }

    /** Android keeps a channel's first settings, so a new sound needs a new channel id. */
    private void createOrdersChannel() {
        NotificationChannel channel = new NotificationChannel(ORDERS_CHANNEL, "New orders", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Alerts for new orders in your store");
        AudioAttributes audio = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        channel.setSound(Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.new_order), audio);
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 250, 150, 250 });
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    /**
     * Android draws apps behind the status and navigation bars. The admin screens expect the browser's behaviour, so the
     * whole window is padded here and Capacitor's own inset handling is switched off in capacitor.config.json.
     */
    private void keepClearOfSystemBars() {
        View content = findViewById(android.R.id.content);
        content.setBackgroundColor(Color.parseColor("#fbfcfb"));
        WindowCompat.getInsetsController(getWindow(), content).setAppearanceLightStatusBars(true);
        WindowCompat.getInsetsController(getWindow(), content).setAppearanceLightNavigationBars(true);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime()
            );
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
