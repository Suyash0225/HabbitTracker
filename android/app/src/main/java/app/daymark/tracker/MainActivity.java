package app.daymark.tracker;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DaymarkAlarmPlugin.class);
        registerPlugin(GeminiVoicePlugin.class);
        super.onCreate(savedInstanceState);
        AlarmSoundService.ensureChannels(this);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('daymark-app-back'));",
                        null
                    );
                } else {
                    finishAffinity();
                }
            }
        });
    }
}
