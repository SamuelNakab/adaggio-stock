package com.adaggio.stock;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.UserManager;
import android.provider.Settings;

/** Lógica del modo kiosco, compartida por la actividad y el plugin. */
final class Kiosk {
    private static final String PREFS = "kiosk";
    private static final String KEY_DISABLED = "disabled_by_admin";

    private Kiosk() {}

    static boolean isDeviceOwner(Context ctx) {
        DevicePolicyManager dpm = (DevicePolicyManager) ctx.getSystemService(Context.DEVICE_POLICY_SERVICE);
        return dpm != null && dpm.isDeviceOwnerApp(ctx.getPackageName());
    }

    static boolean isLocked(Context ctx) {
        ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
        return am != null && am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
    }

    static boolean disabledByAdmin(Context ctx) {
        return prefs(ctx).getBoolean(KEY_DISABLED, false);
    }

    static void setDisabledByAdmin(Context ctx, boolean disabled) {
        prefs(ctx).edit().putBoolean(KEY_DISABLED, disabled).apply();
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Entra en modo kiosco. Con Device Owner es total; sin él, Android pide confirmar "fijar app". */
    static void enter(Activity activity) {
        if (isDeviceOwner(activity)) configureOwner(activity);
        if (!isLocked(activity)) activity.startLockTask();
    }

    static void exit(Activity activity) {
        if (isLocked(activity)) activity.stopLockTask();
    }

    /** Ajustes que solo puede hacer el Device Owner: la app queda como única pantalla, sin bloqueo y siempre encendida. */
    private static void configureOwner(Activity activity) {
        DevicePolicyManager dpm = (DevicePolicyManager) activity.getSystemService(Context.DEVICE_POLICY_SERVICE);
        ComponentName admin = new ComponentName(activity, AdminReceiver.class);
        String pkg = activity.getPackageName();
        try {
            dpm.setLockTaskPackages(admin, new String[] { pkg });
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_NONE);
            }
            IntentFilter home = new IntentFilter(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            home.addCategory(Intent.CATEGORY_DEFAULT);
            dpm.addPersistentPreferredActivity(admin, home, new ComponentName(pkg, MainActivity.class.getName()));
            dpm.setKeyguardDisabled(admin, true);
            dpm.setStatusBarDisabled(admin, true);
            dpm.setGlobalSetting(admin, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, "7");
            dpm.addUserRestriction(admin, UserManager.DISALLOW_SAFE_BOOT);
        } catch (SecurityException ignored) {
            // Si algún ajuste no está permitido en este modelo, seguimos con el resto.
        }
    }
}
