package com.adaggio.stock;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Kiosk")
public class KioskPlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("deviceOwner", Kiosk.isDeviceOwner(getContext()));
        r.put("locked", Kiosk.isLocked(getContext()));
        r.put("disabledByAdmin", Kiosk.disabledByAdmin(getContext()));
        r.put("version", version());
        call.resolve(r);
    }

    /** auto=true: lo pide la app al abrir; no hace nada si el admin lo apagó. */
    @PluginMethod
    public void start(PluginCall call) {
        boolean auto = Boolean.TRUE.equals(call.getBoolean("auto", false));
        getActivity().runOnUiThread(() -> {
            try {
                if (auto && Kiosk.disabledByAdmin(getContext())) {
                    call.resolve();
                    return;
                }
                Kiosk.setDisabledByAdmin(getContext(), false);
                Kiosk.enter(getActivity());
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                Kiosk.setDisabledByAdmin(getContext(), true);
                Kiosk.exit(getActivity());
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("URL inválida");
            return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    private String version() {
        try {
            PackageInfo p = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            return p.versionName;
        } catch (Exception e) {
            return "?";
        }
    }
}
