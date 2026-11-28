package app.daymark.tracker;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class AlarmActivity extends AppCompatActivity {
    private int alarmId;
    private String goalId;
    private String title;
    private String toneId;
    private boolean isWakeUp;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null) {
                km.requestDismissKeyguard(this, null);
            }
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
            );
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        Intent intent = getIntent();
        alarmId = intent.getIntExtra(AlarmReceiver.EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
        goalId = intent.getStringExtra(AlarmReceiver.EXTRA_GOAL_ID);
        title = intent.getStringExtra(AlarmReceiver.EXTRA_TITLE);
        String body = intent.getStringExtra(AlarmReceiver.EXTRA_BODY);
        isWakeUp = intent.getBooleanExtra(AlarmReceiver.EXTRA_IS_WAKEUP, true);
        boolean isCountdown = intent.getBooleanExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, false);
        toneId = intent.getStringExtra(AlarmReceiver.EXTRA_TONE_ID);

        if (title == null) title = isCountdown ? "Countdown Finished" : "Wake-up Alarm";
        if (body == null) body = isCountdown ? "Target duration reached." : "Tap below to dismiss.";

        float dp = getResources().getDisplayMetrics().density;

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#121110"));
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = (int) (28 * dp);
        root.setPadding(pad, (int) (72 * dp), pad, (int) (48 * dp));

        TextView subtitleView = new TextView(this);
        subtitleView.setText(isCountdown ? "Daymark Timer Complete" : "Daymark Wake-up Alarm");
        subtitleView.setTextColor(Color.parseColor("#A39D93"));
        subtitleView.setTextSize(14f);
        subtitleView.setGravity(Gravity.CENTER);
        root.addView(subtitleView);

        TextView clockView = new TextView(this);
        String formattedTime = new SimpleDateFormat("h:mm a", Locale.getDefault()).format(new Date());
        clockView.setText(formattedTime);
        clockView.setTextColor(Color.parseColor("#F4F1EC"));
        clockView.setTextSize(54f);
        clockView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        clockView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams clockLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        clockLp.topMargin = (int) (12 * dp);
        root.addView(clockView, clockLp);

        TextView titleView = new TextView(this);
        titleView.setText(title);
        titleView.setTextColor(Color.parseColor("#F4F1EC"));
        titleView.setTextSize(26f);
        titleView.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        titleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = (int) (40 * dp);
        root.addView(titleView, titleLp);

        TextView bodyView = new TextView(this);
        bodyView.setText(body);
        bodyView.setTextColor(Color.parseColor("#A39D93"));
        bodyView.setTextSize(15f);
        bodyView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bodyLp.topMargin = (int) (10 * dp);
        root.addView(bodyView, bodyLp);

        View spacer = new View(this);
        root.addView(spacer, new LinearLayout.LayoutParams(1, 0, 1f));

        Button dismissBtn = createRoundedButton(
            isCountdown ? "Dismiss & Open Daymark" : "Dismiss Alarm",
            Color.parseColor("#4CA683"),
            Color.parseColor("#0E1A15"),
            dp
        );
        dismissBtn.setOnClickListener(v -> {
            stopServiceAlarm();
            if (isCountdown) {
                Intent openMain = new Intent(this, MainActivity.class);
                openMain.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                startActivity(openMain);
            }
            finish();
        });
        root.addView(dismissBtn, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (int) (56 * dp)
        ));

        if (isWakeUp) {
            Button snoozeBtn = createRoundedButton(
                "Snooze 5 Minutes",
                Color.parseColor("#1C1B19"),
                Color.parseColor("#F4F1EC"),
                dp
            );
            snoozeBtn.setOnClickListener(v -> {
                Intent snooze = new Intent(this, AlarmSoundService.class);
                snooze.setAction(AlarmSoundService.ACTION_SNOOZE_ALARM);
                snooze.putExtra(AlarmReceiver.EXTRA_ALARM_ID, alarmId);
                snooze.putExtra(AlarmReceiver.EXTRA_GOAL_ID, goalId != null ? goalId : "");
                snooze.putExtra(AlarmReceiver.EXTRA_TITLE, title);
                snooze.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId != null ? toneId : "classic-alarm");
                startService(snooze);
                finish();
            });
            LinearLayout.LayoutParams snoozeLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                (int) (52 * dp)
            );
            snoozeLp.topMargin = (int) (12 * dp);
            root.addView(snoozeBtn, snoozeLp);
        }

        setContentView(root);
    }

    private Button createRoundedButton(String text, int bgColor, int textColor, float dp) {
        Button btn = new Button(this);
        btn.setText(text);
        btn.setAllCaps(false);
        btn.setTextSize(16f);
        btn.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        btn.setTextColor(textColor);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(bgColor);
        bg.setCornerRadius(16 * dp);
        btn.setBackground(bg);
        return btn;
    }

    private void stopServiceAlarm() {
        Intent stop = new Intent(this, AlarmSoundService.class);
        stop.setAction(AlarmSoundService.ACTION_STOP_ALARM);
        startService(stop);
    }
}
