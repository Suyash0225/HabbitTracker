package app.daymark.tracker;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;

@CapacitorPlugin(
    name = "DaymarkAlarm",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        ),
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        )
    }
)
public class DaymarkAlarmPlugin extends Plugin {
    private static final long MAX_CUSTOM_AUDIO_BYTES = 30L * 1024L * 1024L;
    private MediaPlayer previewPlayer;
    private final Handler previewHandler = new Handler(Looper.getMainLooper());
    private final Runnable stopPreviewRunnable = this::stopPreviewInternal;
    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;
    private boolean ttsInitializing = false;
    private String pendingTtsText;
    private float pendingTtsRate = 0.85f;
    private float pendingTtsPitch = 0.8f;
    private String pendingTtsLang = "en-US";
    private PluginCall pendingTtsCall;

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();

        String notifState;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            PermissionState st = getPermissionState("notifications");
            if (st == PermissionState.GRANTED) {
                notifState = "granted";
            } else if (st == PermissionState.DENIED) {
                notifState = "denied";
            } else {
                notifState = "prompt";
            }
        } else {
            notifState = NotificationManagerCompat.from(ctx).areNotificationsEnabled() ? "granted" : "denied";
        }

        boolean exactAlarms = AlarmScheduler.canScheduleExactAlarms(ctx);
        boolean batteryIgnored = false;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (pm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            batteryIgnored = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }

        PermissionState micPerm = getPermissionState("microphone");
        String micState;
        if (micPerm == PermissionState.GRANTED) {
            micState = "granted";
        } else if (micPerm == PermissionState.DENIED) {
            micState = "denied";
        } else {
            micState = "prompt";
        }

        ret.put("notifications", notifState);
        ret.put("microphone", micState);
        ret.put("exactAlarms", exactAlarms);
        ret.put("batteryOptimizationIgnored", batteryIgnored);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") == PermissionState.GRANTED) {
                JSObject ret = new JSObject();
                ret.put("granted", true);
                call.resolve(ret);
                return;
            }
            requestPermissionForAlias("notifications", call, "notificationsPermsCallback");
        } else {
            JSObject ret = new JSObject();
            ret.put("granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
            call.resolve(ret);
        }
    }

    @PermissionCallback
    private void notificationsPermsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("microphone", call, "microphonePermsCallback");
    }

    @PermissionCallback
    private void microphonePermsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("microphone") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void syncGoalAlarms(PluginCall call) {
        JSArray alarms = call.getArray("alarms", new JSArray());
        JSONArray jsonArray = alarms != null ? alarms : new JSONArray();
        int count = AlarmScheduler.syncGoalAlarms(getContext(), jsonArray);
        JSObject ret = new JSObject();
        ret.put("scheduledCount", count);
        call.resolve(ret);
    }

    @PluginMethod
    public void scheduleCountdownAlert(PluginCall call) {
        String goalId = call.getString("goalId", "");
        String title = call.getString("title", "Timer finished");
        Long triggerAt = call.getLong("triggerAtEpochMs");
        String toneId = call.getString("toneId", "soft-pulse");

        if (triggerAt == null || triggerAt <= System.currentTimeMillis()) {
            call.resolve();
            return;
        }
        AlarmScheduler.scheduleCountdownAlert(getContext(), goalId, title, triggerAt, toneId);
        call.resolve();
    }

    @PluginMethod
    public void cancelCountdownAlert(PluginCall call) {
        AlarmScheduler.cancelCountdownAlert(getContext());
        call.resolve();
    }

    @PluginMethod
    public void triggerTestAlarm(PluginCall call) {
        String title = call.getString("title", "Wake-up Alarm Test");
        String toneId = call.getString("toneId", "classic-alarm");
        boolean isWakeUp = Boolean.TRUE.equals(call.getBoolean("isWakeUpAlarm", true));
        String mode = call.getString("challengeMode");
        String mantraText = call.getString("mantraText");

        Context ctx = getContext();
        if (mode != null && ("mantra".equals(mode) || "math".equals(mode) || "tap-game".equals(mode) || "none".equals(mode))) {
            SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit().putString(AlarmSoundService.KEY_CHALLENGE_MODE, mode);
            if (mantraText != null && !mantraText.trim().isEmpty()) {
                editor.putString(AlarmSoundService.KEY_CHALLENGE_MANTRA, mantraText.trim());
            }
            editor.apply();
        }

        AlarmSoundService.ensureChannels(ctx);

        Intent serviceIntent = new Intent(ctx, AlarmSoundService.class);
        serviceIntent.setAction(AlarmSoundService.ACTION_START_ALARM);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_TITLE, title);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_BODY, "Complete your wake-up challenge to stop.");
        serviceIntent.putExtra(AlarmReceiver.EXTRA_IS_WAKEUP, isWakeUp);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, !isWakeUp);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);
        ContextCompat.startForegroundService(ctx, serviceIntent);

        if (isWakeUp) {
            Intent alarmUi = new Intent(ctx, AlarmActivity.class);
            alarmUi.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            alarmUi.putExtra(AlarmReceiver.EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
            alarmUi.putExtra(AlarmReceiver.EXTRA_TITLE, title);
            alarmUi.putExtra(AlarmReceiver.EXTRA_BODY, "Complete your wake-up challenge to stop.");
            alarmUi.putExtra(AlarmReceiver.EXTRA_IS_WAKEUP, true);
            alarmUi.putExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, false);
            alarmUi.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);
            ctx.startActivity(alarmUi);
        }
        call.resolve();
    }

    @PluginMethod
    public void saveWakeUpChallengeConfig(PluginCall call) {
        String mode = call.getString("mode", "mantra");
        String mantraText = call.getString("mantraText", AlarmSoundService.DEFAULT_MANTRA);
        if (mode == null || (!"mantra".equals(mode) && !"math".equals(mode) && !"tap-game".equals(mode) && !"none".equals(mode))) {
            mode = "mantra";
        }
        if (mantraText == null || mantraText.trim().isEmpty()) {
            mantraText = AlarmSoundService.DEFAULT_MANTRA;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(AlarmSoundService.KEY_CHALLENGE_MODE, mode)
            .putString(AlarmSoundService.KEY_CHALLENGE_MANTRA, mantraText.trim())
            .apply();
        call.resolve();
    }

    @PluginMethod
    public void temporarilyMuteNativeAlarm(PluginCall call) {
        Long durationMs = call.getLong("durationMs", 8500L);
        Context ctx = getContext();
        Intent mute = new Intent(ctx, AlarmSoundService.class);
        mute.setAction(AlarmSoundService.ACTION_TEMP_MUTE);
        mute.putExtra(AlarmSoundService.EXTRA_MUTE_DURATION_MS, durationMs != null ? durationMs : 8500L);
        ctx.startService(mute);
        call.resolve();
    }

    @PluginMethod
    public void resumeNativeAlarmAudio(PluginCall call) {
        Context ctx = getContext();
        Intent resume = new Intent(ctx, AlarmSoundService.class);
        resume.setAction(AlarmSoundService.ACTION_RESUME_AUDIO);
        ctx.startService(resume);
        call.resolve();
    }

    @PluginMethod
    public void dismissActiveNativeAlarm(PluginCall call) {
        Context ctx = getContext();
        Intent stop = new Intent(ctx, AlarmSoundService.class);
        stop.setAction(AlarmSoundService.ACTION_STOP_ALARM);
        ctx.startService(stop);
        call.resolve();
    }

    @PluginMethod
    public void pickCustomAlarmSound(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("audio/*");
        intent.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        startActivityForResult(call, intent, "handlePickAudioResult");
    }

    @ActivityCallback
    private void handlePickAudioResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) {
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();
        String displayName = queryDisplayName(ctx, uri);
        File outFile = new File(ctx.getFilesDir(), AlarmSoundService.CUSTOM_SOUND_FILENAME);

        try (InputStream in = ctx.getContentResolver().openInputStream(uri);
             FileOutputStream out = new FileOutputStream(outFile)) {
            if (in == null) {
                ret.put("picked", false);
                call.resolve(ret);
                return;
            }
            byte[] buf = new byte[8192];
            long total = 0;
            int read;
            while ((read = in.read(buf)) != -1) {
                total += read;
                if (total > MAX_CUSTOM_AUDIO_BYTES) {
                    break;
                }
                out.write(buf, 0, read);
            }
            out.flush();
            if (total <= 0) {
                ret.put("picked", false);
                call.resolve(ret);
                return;
            }
        } catch (Exception e) {
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }

        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(AlarmSoundService.KEY_CUSTOM_SOUND_PATH, outFile.getAbsolutePath())
            .putString(AlarmSoundService.KEY_CUSTOM_SOUND_NAME, displayName)
            .putBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, true)
            .apply();

        ret.put("picked", true);
        ret.put("name", displayName);
        call.resolve(ret);
    }

    @PluginMethod
    public void getCustomAlarmSoundInfo(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        String path = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_PATH, null);
        String name = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_NAME, null);
        boolean enabled = prefs.getBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, false);
        boolean exists = path != null && new File(path).exists() && new File(path).length() > 0;

        JSObject ret = new JSObject();
        ret.put("hasCustom", exists);
        ret.put("name", exists && name != null ? name : "");
        ret.put("enabled", exists && enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void setUseCustomAlarmSound(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        SharedPreferences prefs = getContext().getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, enabled).apply();
        call.resolve();
    }

    @PluginMethod
    public void previewCustomAlarmSound(PluginCall call) {
        stopPreviewInternal();
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        String path = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_PATH, null);

        JSObject ret = new JSObject();
        if (path == null || !new File(path).exists()) {
            ret.put("playing", false);
            call.resolve(ret);
            return;
        }

        try {
            previewPlayer = new MediaPlayer();
            previewPlayer.setDataSource(path);
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
            previewPlayer.setAudioAttributes(attrs);
            previewPlayer.setOnCompletionListener(mp -> stopPreviewInternal());
            previewPlayer.prepare();
            previewPlayer.start();
            previewHandler.postDelayed(stopPreviewRunnable, 5000L);
            ret.put("playing", true);
        } catch (Exception e) {
            stopPreviewInternal();
            ret.put("playing", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void stopCustomPreview(PluginCall call) {
        stopPreviewInternal();
        call.resolve();
    }

    @PluginMethod
    public void clearCustomAlarmSound(PluginCall call) {
        stopPreviewInternal();
        Context ctx = getContext();
        File outFile = new File(ctx.getFilesDir(), AlarmSoundService.CUSTOM_SOUND_FILENAME);
        if (outFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
        }
        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .remove(AlarmSoundService.KEY_CUSTOM_SOUND_PATH)
            .remove(AlarmSoundService.KEY_CUSTOM_SOUND_NAME)
            .putBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, false)
            .apply();
        call.resolve();
    }

    private void stopPreviewInternal() {
        previewHandler.removeCallbacks(stopPreviewRunnable);
        if (previewPlayer != null) {
            try {
                if (previewPlayer.isPlaying()) previewPlayer.stop();
                previewPlayer.release();
            } catch (Exception ignored) {}
            previewPlayer = null;
        }
    }

    private String queryDisplayName(Context ctx, Uri uri) {
        String fallback = "Custom Alarm Tune";
        try (Cursor cursor = ctx.getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {}
        return fallback;
    }

    private volatile String activeUtteranceId;

    @PluginMethod
    public void speakText(PluginCall call) {
        String rawText = call.getString("text", "");
        String text = rawText != null ? rawText.trim() : "";
        if (text.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            call.resolve(ret);
            return;
        }

        Float rateObj = call.getFloat("rate", 0.85f);
        Float pitchObj = call.getFloat("pitch", 0.8f);
        float rate = rateObj != null ? rateObj : 0.85f;
        float pitch = pitchObj != null ? pitchObj : 0.8f;
        String lang = call.getString("lang", "en-US");

        previewHandler.post(() -> {
            if (textToSpeech != null && ttsReady) {
                boolean started = speakWithInitializedTts(text, rate, pitch, lang);
                JSObject ret = new JSObject();
                ret.put("started", started);
                call.resolve(ret);
                return;
            }

            if (pendingTtsCall != null) {
                JSObject prev = new JSObject();
                prev.put("started", false);
                pendingTtsCall.resolve(prev);
            }
            pendingTtsText = text;
            pendingTtsRate = rate;
            pendingTtsPitch = pitch;
            pendingTtsLang = lang != null ? lang : "en-US";
            pendingTtsCall = call;

            if (!ttsInitializing) {
                ttsInitializing = true;
                textToSpeech = new TextToSpeech(getContext().getApplicationContext(), status -> {
                    previewHandler.post(() -> {
                        ttsInitializing = false;
                        if (status == TextToSpeech.SUCCESS && textToSpeech != null) {
                            ttsReady = true;
                            configureTtsEngine(textToSpeech);
                            if (pendingTtsText != null) {
                                String queuedText = pendingTtsText;
                                float queuedRate = pendingTtsRate;
                                float queuedPitch = pendingTtsPitch;
                                String queuedLang = pendingTtsLang;
                                PluginCall queuedCall = pendingTtsCall;
                                pendingTtsText = null;
                                pendingTtsCall = null;

                                boolean started = speakWithInitializedTts(queuedText, queuedRate, queuedPitch, queuedLang);
                                if (queuedCall != null) {
                                    JSObject ret = new JSObject();
                                    ret.put("started", started);
                                    queuedCall.resolve(ret);
                                }
                            }
                        } else {
                            ttsReady = false;
                            if (pendingTtsCall != null) {
                                JSObject ret = new JSObject();
                                ret.put("started", false);
                                ret.put("error", "Android Text-to-Speech engine is unavailable on this device.");
                                pendingTtsCall.resolve(ret);
                                pendingTtsCall = null;
                                pendingTtsText = null;
                            }
                        }
                    });
                });
            }
        });
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        previewHandler.post(() -> {
            pendingTtsText = null;
            activeUtteranceId = null;
            if (pendingTtsCall != null) {
                JSObject prev = new JSObject();
                prev.put("started", false);
                pendingTtsCall.resolve(prev);
                pendingTtsCall = null;
            }
            if (textToSpeech != null) {
                try {
                    textToSpeech.stop();
                } catch (Exception ignored) {}
            }
            call.resolve();
        });
    }

    private void configureTtsEngine(TextToSpeech tts) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            tts.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            );
        }
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                // Started cleanly
            }

            @Override
            public void onDone(String utteranceId) {
                if (utteranceId != null && !utteranceId.equals(activeUtteranceId)) {
                    return;
                }
                JSObject payload = new JSObject();
                payload.put("utteranceId", utteranceId);
                payload.put("status", "done");
                notifyListeners("ttsEnded", payload);
            }

            @Override
            public void onError(String utteranceId) {
                if (utteranceId != null && !utteranceId.equals(activeUtteranceId)) {
                    return;
                }
                JSObject payload = new JSObject();
                payload.put("utteranceId", utteranceId);
                payload.put("status", "error");
                notifyListeners("ttsEnded", payload);
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                if (utteranceId != null && !utteranceId.equals(activeUtteranceId)) {
                    return;
                }
                JSObject payload = new JSObject();
                payload.put("utteranceId", utteranceId);
                payload.put("status", "error");
                payload.put("errorCode", errorCode);
                notifyListeners("ttsEnded", payload);
            }
        });
    }

    private boolean speakWithInitializedTts(String text, float rate, float pitch, String langTag) {
        if (textToSpeech == null || !ttsReady) return false;
        try {
            Locale targetLocale = Locale.forLanguageTag(langTag != null && !langTag.isEmpty() ? langTag : "en-US");
            int langResult = textToSpeech.setLanguage(targetLocale);
            if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                textToSpeech.setLanguage(Locale.ENGLISH);
            }

            // Prefer a deeper/male English voice when available on device
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                Set<Voice> voices = textToSpeech.getVoices();
                if (voices != null) {
                    Voice preferred = null;
                    for (Voice v : voices) {
                        if (v == null || v.getLocale() == null) continue;
                        if (!"en".equalsIgnoreCase(v.getLocale().getLanguage())) continue;
                        String name = v.getName() != null ? v.getName().toLowerCase(Locale.US) : "";
                        if (!v.isNetworkConnectionRequired() && (name.contains("male") || name.contains("iom") || name.contains("iob") || name.contains("tpd"))) {
                            preferred = v;
                            break;
                        }
                    }
                    if (preferred != null) {
                        textToSpeech.setVoice(preferred);
                    }
                }
            }

            float safeRate = Math.max(0.5f, Math.min(2.0f, rate));
            float safePitch = Math.max(0.5f, Math.min(2.0f, pitch));
            textToSpeech.setSpeechRate(safeRate);
            textToSpeech.setPitch(safePitch);

            String utteranceId = "daymark-tts-" + UUID.randomUUID();
            activeUtteranceId = utteranceId;
            int res = textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
            return res == TextToSpeech.SUCCESS;
        } catch (Exception e) {
            return false;
        }
    }

    private void shutdownTtsInternal() {
        pendingTtsText = null;
        pendingTtsCall = null;
        ttsReady = false;
        ttsInitializing = false;
        if (textToSpeech != null) {
            try {
                textToSpeech.stop();
                textToSpeech.shutdown();
            } catch (Exception ignored) {}
            textToSpeech = null;
        }
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        call.resolve();
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(activity::finishAffinity);
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopPreviewInternal();
        shutdownTtsInternal();
        super.handleOnDestroy();
    }
}
