package app.daymark.tracker;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;

@CapacitorPlugin(
    name = "DaymarkAlarm",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class DaymarkAlarmPlugin extends Plugin {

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

        ret.put("notifications", notifState);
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

        Context ctx = getContext();
        AlarmSoundService.ensureChannels(ctx);

        Intent serviceIntent = new Intent(ctx, AlarmSoundService.class);
        serviceIntent.setAction(AlarmSoundService.ACTION_START_ALARM);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_TITLE, title);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_BODY, "Testing Android alarm sound and vibration.");
        serviceIntent.putExtra(AlarmReceiver.EXTRA_IS_WAKEUP, isWakeUp);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, !isWakeUp);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);
        ContextCompat.startForegroundService(ctx, serviceIntent);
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
}
