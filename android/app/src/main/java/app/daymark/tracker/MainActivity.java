package app.daymark.tracker;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DaymarkAlarmPlugin.class);
        registerPlugin(GeminiVoicePlugin.class);
        super.onCreate(savedInstanceState);
        AlarmSoundService.ensureChannels(this);
    }
}
