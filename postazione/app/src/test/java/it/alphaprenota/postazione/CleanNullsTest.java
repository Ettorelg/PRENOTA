package it.alphaprenota.postazione;

import static org.junit.Assert.*;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

@RunWith(RobolectricTestRunner.class)
public class CleanNullsTest {
    @Test public void nullFieldsBecomeEmpty() throws Exception {
        JSONObject snap = new JSONObject("{\"customers\":[{\"name\":\"A\",\"phone\":null,\"email\":null,\"notes\":null}]}");
        Engine.cleanNulls(snap);
        JSONObject c = snap.getJSONArray("customers").getJSONObject(0);
        assertEquals("", c.optString("phone"));
        assertEquals("", c.optString("email"));
        assertEquals("A", c.optString("name"));
    }
}
