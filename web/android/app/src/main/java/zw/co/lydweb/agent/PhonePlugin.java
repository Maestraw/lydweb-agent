package zw.co.lydweb.agent;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintManager;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** What a web page cannot do by itself on Android: hear the back button, and print. See web/src/phone.js. */
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {

    @Override
    public void load() {
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (hasListeners("back")) notifyListeners("back", new JSObject());
                else getActivity().moveTaskToBack(true);
            }
        });
    }

    /** Leaves the app as it is, so that it opens again where they were. */
    @PluginMethod
    public void leave(PluginCall call) {
        getActivity().runOnUiThread(() -> { getActivity().moveTaskToBack(true); call.resolve(); });
    }

    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Lydweb Agent");
        getActivity().runOnUiThread(() -> {
            PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            if (printer == null) { call.reject("This phone cannot print."); return; }
            printer.print(name, getBridge().getWebView().createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
            call.resolve();
        });
    }
}
