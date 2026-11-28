package app.daymark.tracker;

import android.Manifest;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.InputType;
import android.text.Layout;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.BackgroundColorSpan;
import android.text.style.ForegroundColorSpan;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Random;

public class AlarmActivity extends AppCompatActivity {
    private static final int REQ_RECORD_AUDIO = 4041;
    private static final int MATH_TOTAL_STEPS = 3;
    private static final int TAP_TOTAL_ROUNDS = 2;

    private int alarmId;
    private String goalId;
    private String title;
    private String toneId;
    private boolean isWakeUp;
    private boolean isCountdown;
    private boolean enforceChallenge;
    private boolean challengeSolved = false;

    private String challengeMode = "mantra";
    private String targetMantra = AlarmSoundService.DEFAULT_MANTRA;
    private boolean isLongManifestation = false;

    // Voice Mantra + Teleprompter state
    private SpeechRecognizer speechRecognizer;
    private boolean isListening = false;
    private String cumulativeSpoken = "";
    private String latestSessionSpoken = "";
    private Button speakBtn;
    private ScrollView mantraScrollView;
    private TextView mantraBox;
    private TextView mantraProgressView;
    private TextView mantraStatusView;
    private TextView heardView;

    // Math state
    private final Random random = new Random();
    private int mathStep = 0;
    private int currentMathAnswer = 0;
    private TextView mathProgressView;
    private TextView mathEquationView;
    private TextView mathFeedbackView;
    private EditText mathInput;
    private Button mathCheckBtn;

    // Tap sequence state
    private int tapRound = 1;
    private int nextTapExpected = 1;
    private TextView tapRoundView;
    private TextView tapHintView;
    private TextView tapFeedbackView;
    private LinearLayout tapGridContainer;

    private static final class MantraEvalResult {
        final boolean matched;
        final int matchedCount;
        final int totalCount;
        final int activeCharOffset;
        final boolean[] tokenMatched;
        final String[] displayTokens;
        final int activeTokenIndex;

        MantraEvalResult(
            boolean matched,
            int matchedCount,
            int totalCount,
            int activeCharOffset,
            boolean[] tokenMatched,
            String[] displayTokens,
            int activeTokenIndex
        ) {
            this.matched = matched;
            this.matchedCount = matchedCount;
            this.totalCount = totalCount;
            this.activeCharOffset = activeCharOffset;
            this.tokenMatched = tokenMatched;
            this.displayTokens = displayTokens;
            this.activeTokenIndex = activeTokenIndex;
        }
    }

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
        isCountdown = intent.getBooleanExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, false);
        toneId = intent.getStringExtra(AlarmReceiver.EXTRA_TONE_ID);

        if (title == null) title = isCountdown ? "Countdown Finished" : "Wake-up Alarm";
        if (body == null) body = isCountdown ? "Target duration reached." : "Complete your wake-up challenge to stop.";

        SharedPreferences prefs = getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        challengeMode = prefs.getString(AlarmSoundService.KEY_CHALLENGE_MODE, "mantra");
        targetMantra = prefs.getString(AlarmSoundService.KEY_CHALLENGE_MANTRA, AlarmSoundService.DEFAULT_MANTRA);
        if (targetMantra == null || targetMantra.trim().isEmpty()) {
            targetMantra = AlarmSoundService.DEFAULT_MANTRA;
        }
        targetMantra = targetMantra.trim();
        isLongManifestation = targetMantra.split("\\s+").length > 12;
        enforceChallenge = isWakeUp && !isCountdown && !"none".equals(challengeMode);

        // Block Back button until the anti-sleep wake-up challenge is solved
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (!enforceChallenge || challengeSolved) {
                    setEnabled(false);
                    finish();
                }
            }
        });

        float dp = getResources().getDisplayMetrics().density;

        ScrollView scrollView = new ScrollView(this);
        scrollView.setFillViewport(true);
        scrollView.setBackgroundColor(Color.parseColor("#121110"));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        int hPad = (int) (20 * dp);
        int baseTop = (int) (18 * dp);
        int baseBottom = (int) (24 * dp);
        root.setPadding(hPad, baseTop, hPad, baseBottom);

        ViewCompat.setOnApplyWindowInsetsListener(scrollView, (v, insets) -> {
            Insets sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
            root.setPadding(
                hPad + sysBars.left,
                baseTop + sysBars.top,
                hPad + sysBars.right,
                baseBottom + sysBars.bottom
            );
            return insets;
        });

        // Header badge + time + title
        TextView subtitleView = new TextView(this);
        subtitleView.setText(isCountdown ? "Daymark Timer Complete" : "Daymark Wake-up Alarm");
        subtitleView.setTextColor(Color.parseColor("#4CA683"));
        subtitleView.setTextSize(13f);
        subtitleView.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        subtitleView.setGravity(Gravity.CENTER);
        root.addView(subtitleView);

        TextView clockView = new TextView(this);
        String formattedTime = new SimpleDateFormat("h:mm a", Locale.getDefault()).format(new Date());
        clockView.setText(formattedTime);
        clockView.setTextColor(Color.parseColor("#F4F1EC"));
        clockView.setTextSize(isLongManifestation ? 40f : 48f);
        clockView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        clockView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams clockLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        clockLp.topMargin = (int) (6 * dp);
        root.addView(clockView, clockLp);

        TextView titleView = new TextView(this);
        titleView.setText(title);
        titleView.setTextColor(Color.parseColor("#F4F1EC"));
        titleView.setTextSize(20f);
        titleView.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        titleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = (int) (6 * dp);
        root.addView(titleView, titleLp);

        if (!enforceChallenge) {
            buildStandardDismissUI(root, body, dp);
        } else if ("math".equals(challengeMode)) {
            buildMathChallengeUI(root, dp);
        } else if ("tap-game".equals(challengeMode)) {
            buildTapGameChallengeUI(root, dp);
        } else {
            buildMantraChallengeUI(root, dp);
        }

        scrollView.addView(root, new ScrollView.LayoutParams(
            ScrollView.LayoutParams.MATCH_PARENT,
            ScrollView.LayoutParams.WRAP_CONTENT
        ));
        setContentView(scrollView);
    }

    private void buildMantraChallengeUI(LinearLayout root, float dp) {
        LinearLayout card = createCard(dp);
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        cardLp.topMargin = (int) (18 * dp);

        LinearLayout headerRow = new LinearLayout(this);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView label = new TextView(this);
        label.setText(isLongManifestation ? "READ MANIFESTATION ALOUD" : "SPEAK YOUR MANTRA TO STOP");
        label.setTextColor(Color.parseColor("#4CA683"));
        label.setTextSize(12f);
        label.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        headerRow.addView(label, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        mantraProgressView = new TextView(this);
        mantraProgressView.setTextColor(Color.parseColor("#A39D93"));
        mantraProgressView.setTextSize(12f);
        mantraProgressView.setTypeface(Typeface.MONOSPACE, Typeface.NORMAL);
        headerRow.addView(mantraProgressView);

        card.addView(headerRow, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        // Dedicated Teleprompter ScrollView (auto-scrolls smoothly as the user reads long manifestations!)
        mantraScrollView = new ScrollView(this);
        GradientDrawable mantraBg = new GradientDrawable();
        mantraBg.setColor(Color.parseColor("#121110"));
        mantraBg.setCornerRadius(14 * dp);
        mantraBg.setStroke((int) (1 * dp), Color.parseColor("#2E2C28"));
        mantraScrollView.setBackground(mantraBg);
        mantraScrollView.setVerticalScrollBarEnabled(true);
        mantraScrollView.setOnTouchListener((v, event) -> {
            if (event.getAction() == MotionEvent.ACTION_DOWN || event.getAction() == MotionEvent.ACTION_MOVE) {
                v.getParent().requestDisallowInterceptTouchEvent(true);
            }
            return false;
        });

        mantraBox = new TextView(this);
        mantraBox.setTextColor(Color.parseColor("#F4F1EC"));
        mantraBox.setTextSize(isLongManifestation ? 18f : 20f);
        mantraBox.setLineSpacing(0f, 1.35f);
        mantraBox.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        mantraBox.setGravity(isLongManifestation ? Gravity.START : Gravity.CENTER);
        mantraBox.setPadding((int) (14 * dp), (int) (14 * dp), (int) (14 * dp), (int) (18 * dp));

        mantraScrollView.addView(mantraBox, new ScrollView.LayoutParams(
            ScrollView.LayoutParams.MATCH_PARENT,
            ScrollView.LayoutParams.WRAP_CONTENT
        ));

        LinearLayout.LayoutParams mantraLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            isLongManifestation ? (int) (215 * dp) : LinearLayout.LayoutParams.WRAP_CONTENT
        );
        mantraLp.topMargin = (int) (12 * dp);
        card.addView(mantraScrollView, mantraLp);

        // Initial teleprompter highlight render
        renderMantraHighlights(evaluateMantra(targetMantra, "", false), dp);

        speakBtn = createRoundedButton(
            "Tap & Speak Mantra Out Loud",
            Color.parseColor("#4CA683"),
            Color.parseColor("#0E1A15"),
            dp
        );
        speakBtn.setOnClickListener(v -> handleSpeakButtonClicked());
        LinearLayout.LayoutParams speakLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (int) (54 * dp)
        );
        speakLp.topMargin = (int) (14 * dp);
        card.addView(speakBtn, speakLp);

        TextView helperText = new TextView(this);
        helperText.setText(isLongManifestation
            ? "Auto-scrolls smoothly as you speak. Alarm stays paused while reading and resumes if stopped early."
            : "Alarm pauses while listening. If words don't match, it rings again automatically.");
        helperText.setTextColor(Color.parseColor("#A39D93"));
        helperText.setTextSize(12f);
        helperText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams helperLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        helperLp.topMargin = (int) (8 * dp);
        card.addView(helperText, helperLp);

        heardView = new TextView(this);
        heardView.setTextColor(Color.parseColor("#F4F1EC"));
        heardView.setTextSize(12.5f);
        heardView.setMaxLines(2);
        heardView.setVisibility(View.GONE);
        LinearLayout.LayoutParams heardLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        heardLp.topMargin = (int) (8 * dp);
        card.addView(heardView, heardLp);

        mantraStatusView = new TextView(this);
        mantraStatusView.setTextColor(Color.parseColor("#F59E0B"));
        mantraStatusView.setTextSize(13f);
        mantraStatusView.setVisibility(View.GONE);
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        statusLp.topMargin = (int) (8 * dp);
        card.addView(mantraStatusView, statusLp);

        // Divider + Type Fallback
        View divider = new View(this);
        divider.setBackgroundColor(Color.parseColor("#2E2C28"));
        LinearLayout.LayoutParams divLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (int) (1 * dp)
        );
        divLp.topMargin = (int) (14 * dp);
        divLp.bottomMargin = (int) (12 * dp);
        card.addView(divider, divLp);

        TextView typeLabel = new TextView(this);
        typeLabel.setText("Offline or mic unavailable? Type the text below:");
        typeLabel.setTextColor(Color.parseColor("#A39D93"));
        typeLabel.setTextSize(12f);
        card.addView(typeLabel);

        EditText mantraInput = createStyledEditText("Type the words above...", InputType.TYPE_CLASS_TEXT, dp);
        mantraInput.setLongClickable(false);
        mantraInput.setTextIsSelectable(false);
        LinearLayout.LayoutParams inputLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (int) (48 * dp)
        );
        inputLp.topMargin = (int) (8 * dp);
        card.addView(mantraInput, inputLp);

        Button verifyBtn = createRoundedButton(
            "Verify Typed Text & Stop",
            Color.parseColor("#252320"),
            Color.parseColor("#4CA683"),
            dp
        );
        verifyBtn.setOnClickListener(v -> {
            String typed = mantraInput.getText().toString();
            MantraEvalResult res = evaluateMantra(targetMantra, typed, true);
            renderMantraHighlights(res, dp);
            if (res.matched) {
                completeChallengeAndFinish();
            } else {
                showMantraStatus("Matched " + res.matchedCount + "/" + res.totalCount + " words. Type accurately to stop.");
            }
        });
        LinearLayout.LayoutParams verifyLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (int) (48 * dp)
        );
        verifyLp.topMargin = (int) (10 * dp);
        card.addView(verifyBtn, verifyLp);

        root.addView(card, cardLp);
        addNoSnoozeFooter(root, dp);
    }

    private void renderMantraHighlights(MantraEvalResult eval, float dp) {
        if (mantraBox == null) return;
        SpannableStringBuilder sb = new SpannableStringBuilder();
        int activeOffset = 0;

        for (int i = 0; i < eval.displayTokens.length; i++) {
            String tok = eval.displayTokens[i];
            if (i > 0) {
                sb.append(" ");
            }
            int start = sb.length();
            sb.append(tok);
            int end = sb.length();

            if (i == eval.activeTokenIndex) {
                activeOffset = start;
            }
            if (eval.tokenMatched[i]) {
                sb.setSpan(
                    new ForegroundColorSpan(Color.parseColor("#4CA683")),
                    start,
                    end,
                    Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
                );
            } else if (i == eval.activeTokenIndex && !eval.matched) {
                sb.setSpan(
                    new BackgroundColorSpan(Color.parseColor("#334CA683")),
                    start,
                    end,
                    Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
                );
                sb.setSpan(
                    new ForegroundColorSpan(Color.parseColor("#FFFFFF")),
                    start,
                    end,
                    Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
                );
            }
        }

        mantraBox.setText(sb);

        if (mantraProgressView != null) {
            int pct = (int) Math.round((eval.matchedCount * 100.0) / Math.max(1, eval.totalCount));
            mantraProgressView.setText(pct + "% (" + eval.matchedCount + "/" + eval.totalCount + ")");
        }

        final int scrollCharOffset = activeOffset;
        if (mantraScrollView != null && isLongManifestation) {
            mantraScrollView.post(() -> {
                Layout layout = mantraBox.getLayout();
                if (layout == null) return;
                int safeOffset = Math.max(0, Math.min(scrollCharOffset, mantraBox.getText().length()));
                int line = layout.getLineForOffset(safeOffset);
                int lineTop = layout.getLineTop(line);
                int targetY = Math.max(0, lineTop - (int) (72 * dp));
                mantraScrollView.smoothScrollTo(0, targetY);
            });
        }
    }

    private long computeMuteDurationMs() {
        int words = targetMantra.split("\\s+").length;
        return Math.max(10000L, Math.min(90000L, words * 900L + 6000L));
    }

    private String detectSpeechLocale() {
        for (int i = 0; i < targetMantra.length(); i++) {
            char c = targetMantra.charAt(i);
            if (c >= '\u0900' && c <= '\u097F') {
                return "hi-IN";
            }
        }
        return Locale.getDefault().toString();
    }

    private void handleSpeakButtonClicked() {
        if (isListening && speechRecognizer != null) {
            speechRecognizer.stopListening();
            return;
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.RECORD_AUDIO }, REQ_RECORD_AUDIO);
            return;
        }
        startVoiceRecognition();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_RECORD_AUDIO) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startVoiceRecognition();
            } else {
                showMantraStatus("Microphone permission denied. Type your mantra below to stop the alarm.");
            }
        }
    }

    private void startVoiceRecognition() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            showMantraStatus("Voice recognition service unavailable on this device. Type your text below.");
            return;
        }

        if (!isLongManifestation) {
            cumulativeSpoken = "";
        }
        latestSessionSpoken = "";

        final long muteDuration = computeMuteDurationMs();
        sendServiceAction(AlarmSoundService.ACTION_TEMP_MUTE, muteDuration);
        destroySpeechRecognizer();

        final float dp = getResources().getDisplayMetrics().density;

        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
        speechRecognizer.setRecognitionListener(new RecognitionListener() {
            @Override
            public void onReadyForSpeech(Bundle params) {
                isListening = true;
                updateSpeakButtonStyle(true);
                showMantraStatus("Listening… keep reading smoothly!");
            }

            @Override
            public void onBeginningOfSpeech() {}

            @Override
            public void onRmsChanged(float rmsdB) {}

            @Override
            public void onBufferReceived(byte[] buffer) {}

            @Override
            public void onEndOfSpeech() {
                isListening = false;
                updateSpeakButtonStyle(false);
            }

            @Override
            public void onError(int error) {
                isListening = false;
                updateSpeakButtonStyle(false);
                if (isLongManifestation && !latestSessionSpoken.isEmpty()) {
                    cumulativeSpoken = latestSessionSpoken;
                }
                if (!challengeSolved) {
                    sendServiceAction(AlarmSoundService.ACTION_RESUME_AUDIO, 0L);
                    showMantraStatus(isLongManifestation
                        ? "Voice paused — alarm resumed! Tap Speak to continue where you left off."
                        : "Could not match voice — alarm resumed! Speak loudly or type below.");
                }
            }

            @Override
            public void onResults(Bundle results) {
                isListening = false;
                updateSpeakButtonStyle(false);
                boolean matched = checkSpeechResults(results, dp, muteDuration);
                if (isLongManifestation && !latestSessionSpoken.isEmpty()) {
                    cumulativeSpoken = latestSessionSpoken;
                }
                if (!matched && !challengeSolved) {
                    sendServiceAction(AlarmSoundService.ACTION_RESUME_AUDIO, 0L);
                    showMantraStatus(isLongManifestation
                        ? "Keep going! Tap Continue Speaking to finish the remaining lines."
                        : "Mantra didn't match yet — alarm resumed! Try again or type below.");
                }
            }

            @Override
            public void onPartialResults(Bundle partialResults) {
                checkSpeechResults(partialResults, dp, muteDuration);
            }

            @Override
            public void onEvent(int eventType, Bundle params) {}
        });

        Intent recIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, detectSpeechLocale());
        recIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        recIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        if (isLongManifestation) {
            recIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 4000L);
            recIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 3500L);
        }

        try {
            isListening = true;
            updateSpeakButtonStyle(true);
            speechRecognizer.startListening(recIntent);
        } catch (Exception e) {
            isListening = false;
            updateSpeakButtonStyle(false);
            sendServiceAction(AlarmSoundService.ACTION_RESUME_AUDIO, 0L);
            showMantraStatus("Could not start voice listener. Type your text below to stop.");
        }
    }

    private boolean checkSpeechResults(Bundle bundle, float dp, long muteDuration) {
        if (bundle == null) return false;
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) return false;

        MantraEvalResult bestEval = null;
        String bestMerged = "";
        for (String candidate : matches) {
            if (candidate == null || candidate.trim().isEmpty()) continue;
            String merged = cumulativeSpoken.isEmpty()
                ? candidate.trim()
                : (cumulativeSpoken + " " + candidate.trim()).trim();
            MantraEvalResult eval = evaluateMantra(targetMantra, merged, false);
            if (bestEval == null || eval.matched || eval.matchedCount > bestEval.matchedCount) {
                bestEval = eval;
                bestMerged = merged;
            }
            if (eval.matched) break;
        }

        if (bestEval == null) return false;
        latestSessionSpoken = bestMerged;
        renderMantraHighlights(bestEval, dp);

        if (heardView != null && !bestMerged.isEmpty()) {
            heardView.setText("Heard: \"" + bestMerged + "\"");
            heardView.setVisibility(View.VISIBLE);
        }

        if (bestEval.matched) {
            completeChallengeAndFinish();
            return true;
        }

        if (isLongManifestation) {
            sendServiceAction(AlarmSoundService.ACTION_TEMP_MUTE, muteDuration);
        }
        return false;
    }

    private void updateSpeakButtonStyle(boolean listening) {
        if (speakBtn == null) return;
        float dp = getResources().getDisplayMetrics().density;
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(16 * dp);
        if (listening) {
            speakBtn.setText("Listening… Keep Reading");
            bg.setColor(Color.parseColor("#D97706"));
            speakBtn.setTextColor(Color.parseColor("#121110"));
        } else {
            speakBtn.setText(isLongManifestation && !cumulativeSpoken.isEmpty()
                ? "Continue Speaking Manifestation"
                : "Tap & Speak Mantra Out Loud");
            bg.setColor(Color.parseColor("#4CA683"));
            speakBtn.setTextColor(Color.parseColor("#0E1A15"));
        }
        speakBtn.setBackground(bg);
    }

    private void showMantraStatus(String msg) {
        if (mantraStatusView != null) {
            mantraStatusView.setText(msg);
            mantraStatusView.setVisibility(View.VISIBLE);
        }
    }

    // --- Math Wake-Up Challenge ---

    private void buildMathChallengeUI(LinearLayout root, float dp) {
        LinearLayout card = createCard(dp);
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        cardLp.topMargin = (int) (24 * dp);

        mathProgressView = new TextView(this);
        mathProgressView.setTextColor(Color.parseColor("#4CA683"));
        mathProgressView.setTextSize(13f);
        mathProgressView.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        card.addView(mathProgressView);

        mathEquationView = new TextView(this);
        mathEquationView.setTextColor(Color.parseColor("#F4F1EC"));
        mathEquationView.setTextSize(34f);
        mathEquationView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        mathEquationView.setGravity(Gravity.CENTER);
        mathEquationView.setPadding((int) (12 * dp), (int) (20 * dp), (int) (12 * dp), (int) (20 * dp));
        GradientDrawable eqBg = new GradientDrawable();
        eqBg.setColor(Color.parseColor("#121110"));
        eqBg.setCornerRadius(14 * dp);
        eqBg.setStroke((int) (1 * dp), Color.parseColor("#2E2C28"));
        mathEquationView.setBackground(eqBg);
        LinearLayout.LayoutParams eqLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        eqLp.topMargin = (int) (12 * dp);
        card.addView(mathEquationView, eqLp);

        mathInput = createStyledEditText(
            "Enter answer",
            InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_SIGNED,
            dp
        );
        mathInput.setGravity(Gravity.CENTER);
        mathInput.setTextSize(22f);
        mathInput.setImeOptions(EditorInfo.IME_ACTION_DONE);
        mathInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                verifyMathAnswer();
                return true;
            }
            return false;
        });
        LinearLayout.LayoutParams inputLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (int) (54 * dp)
        );
        inputLp.topMargin = (int) (14 * dp);
        card.addView(mathInput, inputLp);

        mathFeedbackView = new TextView(this);
        mathFeedbackView.setTextColor(Color.parseColor("#F59E0B"));
        mathFeedbackView.setTextSize(13f);
        mathFeedbackView.setVisibility(View.GONE);
        LinearLayout.LayoutParams fbLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        fbLp.topMargin = (int) (8 * dp);
        card.addView(mathFeedbackView, fbLp);

        mathCheckBtn = createRoundedButton(
            "Check Answer (1/3)",
            Color.parseColor("#4CA683"),
            Color.parseColor("#0E1A15"),
            dp
        );
        mathCheckBtn.setOnClickListener(v -> verifyMathAnswer());
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (int) (54 * dp)
        );
        btnLp.topMargin = (int) (14 * dp);
        card.addView(mathCheckBtn, btnLp);

        root.addView(card, cardLp);
        addNoSnoozeFooter(root, dp);
        loadNextMathQuestion();
    }

    private void loadNextMathQuestion() {
        String prompt;
        if (mathStep == 0) {
            int a = 14 + random.nextInt(36);
            int b = 12 + random.nextInt(28);
            currentMathAnswer = a + b;
            prompt = a + " + " + b + " = ?";
        } else if (mathStep == 1) {
            int a = 42 + random.nextInt(48);
            int b = 13 + random.nextInt(a - 21);
            currentMathAnswer = a - b;
            prompt = a + " - " + b + " = ?";
        } else {
            int a = 4 + random.nextInt(6);
            int b = 6 + random.nextInt(8);
            int c = 3 + random.nextInt(12);
            currentMathAnswer = a * b + c;
            prompt = a + " × " + b + " + " + c + " = ?";
        }

        mathProgressView.setText("MATH WAKE-UP CHALLENGE · SOLVED " + mathStep + " / " + MATH_TOTAL_STEPS);
        mathEquationView.setText(prompt);
        mathCheckBtn.setText("Check Answer (" + (mathStep + 1) + "/" + MATH_TOTAL_STEPS + ")");
        mathInput.setText("");
    }

    private void verifyMathAnswer() {
        String raw = mathInput.getText().toString().trim();
        try {
            int val = Integer.parseInt(raw);
            if (val == currentMathAnswer) {
                mathFeedbackView.setVisibility(View.GONE);
                mathStep++;
                if (mathStep >= MATH_TOTAL_STEPS) {
                    completeChallengeAndFinish();
                } else {
                    loadNextMathQuestion();
                }
                return;
            }
        } catch (NumberFormatException ignored) {}

        mathFeedbackView.setText("Wrong answer — alarm keeps ringing! Try again.");
        mathFeedbackView.setVisibility(View.VISIBLE);
        mathInput.setText("");
    }

    // --- 1-6 Tap Sequence Wake-Up Game ---

    private void buildTapGameChallengeUI(LinearLayout root, float dp) {
        LinearLayout card = createCard(dp);
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        cardLp.topMargin = (int) (24 * dp);

        tapRoundView = new TextView(this);
        tapRoundView.setTextColor(Color.parseColor("#4CA683"));
        tapRoundView.setTextSize(13f);
        tapRoundView.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        card.addView(tapRoundView);

        tapHintView = new TextView(this);
        tapHintView.setTextColor(Color.parseColor("#A39D93"));
        tapHintView.setTextSize(13f);
        LinearLayout.LayoutParams hintLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        hintLp.topMargin = (int) (6 * dp);
        card.addView(tapHintView, hintLp);

        tapGridContainer = new LinearLayout(this);
        tapGridContainer.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams gridLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        gridLp.topMargin = (int) (14 * dp);
        card.addView(tapGridContainer, gridLp);

        tapFeedbackView = new TextView(this);
        tapFeedbackView.setTextColor(Color.parseColor("#F59E0B"));
        tapFeedbackView.setTextSize(13f);
        tapFeedbackView.setVisibility(View.GONE);
        LinearLayout.LayoutParams fbLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        fbLp.topMargin = (int) (10 * dp);
        card.addView(tapFeedbackView, fbLp);

        root.addView(card, cardLp);
        addNoSnoozeFooter(root, dp);
        renderTapGameRound(dp);
    }

    private void renderTapGameRound(float dp) {
        nextTapExpected = 1;
        tapRoundView.setText("TAP 1 → 6 IN ORDER · ROUND " + tapRound + " / " + TAP_TOTAL_ROUNDS);
        tapHintView.setText("Tap 1 next. A wrong tap resets the round.");

        List<Integer> numbers = new ArrayList<>();
        for (int i = 1; i <= 6; i++) numbers.add(i);
        Collections.shuffle(numbers, random);

        rebuildTapGrid(numbers, dp);
    }

    private void rebuildTapGrid(List<Integer> numbers, float dp) {
        tapGridContainer.removeAllViews();
        int gap = (int) (10 * dp);

        for (int row = 0; row < 2; row++) {
            LinearLayout rowLayout = new LinearLayout(this);
            rowLayout.setOrientation(LinearLayout.HORIZONTAL);
            LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            if (row > 0) rowLp.topMargin = gap;

            for (int col = 0; col < 3; col++) {
                final int tileNum = numbers.get(row * 3 + col);
                boolean cleared = tileNum < nextTapExpected;
                Button tileBtn = createRoundedButton(
                    cleared ? "✓" : String.valueOf(tileNum),
                    cleared ? Color.parseColor("#4CA683") : Color.parseColor("#121110"),
                    cleared ? Color.parseColor("#0E1A15") : Color.parseColor("#F4F1EC"),
                    dp
                );
                tileBtn.setTextSize(24f);
                tileBtn.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
                tileBtn.setEnabled(!cleared);
                tileBtn.setOnClickListener(v -> {
                    if (tileNum == nextTapExpected) {
                        tapFeedbackView.setVisibility(View.GONE);
                        if (tileNum == 6) {
                            if (tapRound >= TAP_TOTAL_ROUNDS) {
                                completeChallengeAndFinish();
                            } else {
                                tapRound++;
                                renderTapGameRound(dp);
                            }
                        } else {
                            nextTapExpected++;
                            tapHintView.setText("Tap " + nextTapExpected + " next. Stay sharp!");
                            rebuildTapGrid(numbers, dp);
                        }
                    } else {
                        tapFeedbackView.setText("Expected " + nextTapExpected + " — round reset!");
                        tapFeedbackView.setVisibility(View.VISIBLE);
                        nextTapExpected = 1;
                        tapHintView.setText("Tap 1 next. A wrong tap resets the round.");
                        rebuildTapGrid(numbers, dp);
                    }
                });

                LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                    0,
                    (int) (72 * dp),
                    1f
                );
                if (col > 0) btnLp.leftMargin = gap;
                rowLayout.addView(tileBtn, btnLp);
            }

            tapGridContainer.addView(rowLayout, rowLp);
        }
    }

    // --- Standard 1-Tap Dismiss (Countdown or challengeMode == "none") ---

    private void buildStandardDismissUI(LinearLayout root, String body, float dp) {
        TextView bodyView = new TextView(this);
        bodyView.setText(body);
        bodyView.setTextColor(Color.parseColor("#A39D93"));
        bodyView.setTextSize(15f);
        bodyView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bodyLp.topMargin = (int) (12 * dp);
        root.addView(bodyView, bodyLp);

        View spacer = new View(this);
        root.addView(spacer, new LinearLayout.LayoutParams(1, (int) (48 * dp), 1f));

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
    }

    // --- Sequential + Fuzzy Mantra Evaluator (English, Hinglish & Hindi Devanagari) ---

    private static String normalizeText(String raw) {
        if (raw == null) return "";
        return raw.toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9\\s\\u0900-\\u097F]", " ")
            .replaceAll("\\s+", " ")
            .trim();
    }

    private static int levenshtein(String a, String b) {
        if (a.equals(b)) return 0;
        if (a.isEmpty()) return b.length();
        if (b.isEmpty()) return a.length();
        int[] prev = new int[b.length() + 1];
        int[] curr = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) prev[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            curr[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                curr[j] = Math.min(Math.min(prev[j] + 1, curr[j - 1] + 1), prev[j - 1] + cost);
            }
            System.arraycopy(curr, 0, prev, 0, b.length() + 1);
        }
        return prev[b.length()];
    }

    private static boolean singleWordMatches(String tw, String aw, boolean strictTyping) {
        if (tw.isEmpty()) return true;
        if (tw.equals(aw)) return true;
        if (!strictTyping) {
            int maxEdits = tw.length() >= 7 ? 2 : (tw.length() >= 4 ? 1 : 0);
            if (maxEdits > 0 && Math.abs(aw.length() - tw.length()) <= maxEdits) {
                return levenshtein(tw, aw) <= maxEdits;
            }
        }
        return false;
    }

    private static MantraEvalResult evaluateMantra(String targetRaw, String attemptRaw, boolean strictTyping) {
        String safeTarget = (targetRaw != null && !targetRaw.trim().isEmpty())
            ? targetRaw.trim()
            : AlarmSoundService.DEFAULT_MANTRA;
        String[] displayTokens = safeTarget.split("\\s+");
        String[] cleanTokens = new String[displayTokens.length];
        for (int i = 0; i < displayTokens.length; i++) {
            cleanTokens[i] = normalizeText(displayTokens[i]);
        }

        boolean[] matchedFlags = new boolean[displayTokens.length];
        String normAttempt = normalizeText(attemptRaw);
        String[] attemptWords = normAttempt.isEmpty() ? new String[0] : normAttempt.split(" ");

        boolean isLong = displayTokens.length > 10;
        int seqCursor = 0;

        if (attemptWords.length > 0) {
            if (isLong) {
                int lookahead = strictTyping ? 3 : 8;
                for (String spoken : attemptWords) {
                    if (seqCursor >= displayTokens.length) break;
                    int limit = Math.min(displayTokens.length, seqCursor + lookahead);
                    for (int idx = seqCursor; idx < limit; idx++) {
                        String clean = cleanTokens[idx];
                        if (clean.isEmpty()) {
                            matchedFlags[idx] = true;
                            if (idx == seqCursor) seqCursor = idx + 1;
                            continue;
                        }
                        if (!matchedFlags[idx] && singleWordMatches(clean, spoken, strictTyping)) {
                            matchedFlags[idx] = true;
                            if (idx - seqCursor <= 3) {
                                seqCursor = idx + 1;
                            }
                            break;
                        }
                    }
                }
            } else {
                int lastIdx = -1;
                for (int i = 0; i < displayTokens.length; i++) {
                    String clean = cleanTokens[i];
                    if (clean.isEmpty()) {
                        matchedFlags[i] = true;
                        continue;
                    }
                    for (String spoken : attemptWords) {
                        if (singleWordMatches(clean, spoken, strictTyping)) {
                            matchedFlags[i] = true;
                            lastIdx = i;
                            break;
                        }
                    }
                }
                seqCursor = Math.min(displayTokens.length, lastIdx + 1);
            }
        }

        int totalCount = 0;
        int matchedCount = 0;
        for (int i = 0; i < displayTokens.length; i++) {
            if (!cleanTokens[i].isEmpty()) {
                totalCount++;
                if (matchedFlags[i]) matchedCount++;
            }
        }
        totalCount = Math.max(1, totalCount);

        double ratio = (double) matchedCount / totalCount;
        double threshold = strictTyping ? 1.0 : (totalCount <= 2 ? 1.0 : 0.72);
        boolean matched = attemptWords.length > 0 && ratio >= threshold;

        int activeTokenIndex;
        if (matched) {
            activeTokenIndex = Math.max(0, displayTokens.length - 1);
        } else if (isLong) {
            activeTokenIndex = Math.min(Math.max(0, displayTokens.length - 1), seqCursor);
        } else {
            activeTokenIndex = 0;
            for (int i = 0; i < displayTokens.length; i++) {
                if (!matchedFlags[i]) {
                    activeTokenIndex = i;
                    break;
                }
            }
        }

        return new MantraEvalResult(
            matched,
            matched && !strictTyping ? totalCount : matchedCount,
            totalCount,
            0,
            matchedFlags,
            displayTokens,
            activeTokenIndex
        );
    }

    // --- UI Helpers & Lifecycle ---

    private LinearLayout createCard(float dp) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (16 * dp);
        card.setPadding(pad, pad, pad, pad);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#1C1B19"));
        bg.setCornerRadius(22 * dp);
        bg.setStroke((int) (1 * dp), Color.parseColor("#2E2C28"));
        card.setBackground(bg);
        return card;
    }

    private EditText createStyledEditText(String hint, int inputType, float dp) {
        EditText edit = new EditText(this);
        edit.setHint(hint);
        edit.setHintTextColor(Color.parseColor("#6B655E"));
        edit.setTextColor(Color.parseColor("#F4F1EC"));
        edit.setTextSize(15f);
        edit.setInputType(inputType);
        edit.setSingleLine(true);
        edit.setPadding((int) (14 * dp), (int) (10 * dp), (int) (14 * dp), (int) (10 * dp));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#121110"));
        bg.setCornerRadius(14 * dp);
        bg.setStroke((int) (1 * dp), Color.parseColor("#2E2C28"));
        edit.setBackground(bg);
        return edit;
    }

    private Button createRoundedButton(String text, int bgColor, int textColor, float dp) {
        Button btn = new Button(this);
        btn.setText(text);
        btn.setAllCaps(false);
        btn.setTextSize(15f);
        btn.setTypeface(Typeface.SANS_SERIF, Typeface.BOLD);
        btn.setTextColor(textColor);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(bgColor);
        bg.setCornerRadius(16 * dp);
        btn.setBackground(bg);
        return btn;
    }

    private void addNoSnoozeFooter(LinearLayout root, float dp) {
        TextView footer = new TextView(this);
        footer.setText("No snooze or back bypass — complete the challenge to silence the alarm.");
        footer.setTextColor(Color.parseColor("#A39D93"));
        footer.setTextSize(12f);
        footer.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        lp.topMargin = (int) (14 * dp);
        root.addView(footer, lp);
    }

    private void sendServiceAction(String action, long muteDurationMs) {
        Intent intent = new Intent(this, AlarmSoundService.class);
        intent.setAction(action);
        if (muteDurationMs > 0) {
            intent.putExtra(AlarmSoundService.EXTRA_MUTE_DURATION_MS, muteDurationMs);
        }
        startService(intent);
    }

    private void completeChallengeAndFinish() {
        if (challengeSolved) return;
        challengeSolved = true;
        destroySpeechRecognizer();
        stopServiceAlarm();
        finish();
    }

    private void stopServiceAlarm() {
        Intent stop = new Intent(this, AlarmSoundService.class);
        stop.setAction(AlarmSoundService.ACTION_STOP_ALARM);
        startService(stop);
    }

    private void destroySpeechRecognizer() {
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
                speechRecognizer.destroy();
            } catch (Exception ignored) {}
            speechRecognizer = null;
        }
        isListening = false;
    }

    @Override
    protected void onDestroy() {
        destroySpeechRecognizer();
        super.onDestroy();
    }
}
