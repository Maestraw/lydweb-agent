package zw.co.lydweb.agent;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(PhonePlugin.class);
        super.onCreate(state);
    }
}
