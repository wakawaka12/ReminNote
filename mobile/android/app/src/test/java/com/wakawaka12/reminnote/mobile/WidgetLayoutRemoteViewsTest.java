package com.wakawaka12.reminnote.mobile;

import org.junit.Test;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import java.io.File;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

import javax.xml.parsers.DocumentBuilderFactory;

import static org.junit.Assert.assertTrue;

/**
 * 防止在桌面小组件布局中误用非 @RemoteView 控件（如 <View />），导致启动器报「载入窗口小部件时出现问题」。
 */
public class WidgetLayoutRemoteViewsTest {
    private static final Set<String> ALLOWED_REMOTE_VIEWS = new HashSet<>(Arrays.asList(
            "LinearLayout",
            "FrameLayout",
            "RelativeLayout",
            "GridLayout",
            "TextView",
            "ImageView",
            "Button",
            "ImageButton",
            "ProgressBar",
            "ListView",
            "GridView",
            "ViewFlipper",
            "ViewStub",
            "CheckBox",
            "RadioButton",
            "Switch",
            "Chronometer",
            "AnalogClock",
            "StackView",
            "AdapterViewFlipper"
    ));

    @Test
    public void allWidgetLayoutsUseOnlyAllowedRemoteViewTags() throws Exception {
        File layoutDir = new File("src/main/res/layout");
        if (!layoutDir.isDirectory()) {
            layoutDir = new File("app/src/main/res/layout");
        }
        assertTrue("Cannot locate res/layout directory: " + layoutDir.getAbsolutePath(), layoutDir.isDirectory());

        File[] widgetFiles = layoutDir.listFiles((dir, name) -> name.startsWith("widget_") && name.endsWith(".xml"));
        assertTrue("Expected at least 3 widget layout files", widgetFiles != null && widgetFiles.length >= 3);

        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setNamespaceAware(false);

        for (File file : widgetFiles) {
            Document doc = factory.newDocumentBuilder().parse(file);
            NodeList all = doc.getElementsByTagName("*");
            for (int i = 0; i < all.getLength(); i++) {
                Element el = (Element) all.item(i);
                String tag = el.getTagName();
                assertTrue(
                        file.getName() + " contains disallowed non-RemoteView tag <" + tag + ">",
                        ALLOWED_REMOTE_VIEWS.contains(tag)
                );
            }
        }
    }
}
