import QtQuick
import QtCore
import QtWebEngine
import org.kde.plasma.plasmoid

WallpaperItem {
    id: root
    readonly property string base: StandardPaths.writableLocation(StandardPaths.RuntimeLocation) + "/tidelight/"
    property var regions: []
    Settings {
        id: actions
        location: root.base + "actions.ini"
    }
    Rectangle {
        anchors.fill: parent
        color: "#00191c"
    }
    WebEngineView {
        id: scene
        anchors.fill: parent
        enabled: false
        focus: false
        backgroundColor: "#00191c"
        settings.localContentCanAccessRemoteUrls: false
        settings.localContentCanAccessFileUrls: true
        url: root.base + "scene.html#wallpaper"
        onJavaScriptConsoleMessage: function(level, message) {
            if (message.startsWith("regions:")) root.regions = JSON.parse(message.slice(8))
            if (message.startsWith("action:")) {
                actions.setValue("event", Date.now() + ":" + message.slice(7))
                actions.sync()
            }
        }
    }

    // Plasma's folder view sits above the wallpaper. Observe motion without
    // taking grabs, and accept clicks only within the visible controls.
    Item {
        id: input
        parent: root.Window.window ? root.Window.window.contentItem : null
        anchors.fill: parent
        z: 100
        function send(kind,x,y,delta) {
            scene.runJavaScript("window.desktopPointer?.(" + JSON.stringify([kind,x,y,delta]) + ")")
        }
        HoverHandler {
            id: hover
            onPointChanged: if (hovered) input.send("move",point.position.x,point.position.y,0)
            onHoveredChanged: if (!hovered) input.send("leave",0,0,0)
        }
        MouseArea {
            anchors.fill: parent
            containmentMask: QtObject {
                function contains(p: point): bool {
                    return root.regions.some(r => p.x>=r[0] && p.y>=r[1] && p.x<=r[2] && p.y<=r[3])
                }
            }
            cursorShape: Qt.PointingHandCursor
            hoverEnabled: true
            onPressed: mouse => input.send("down",mouse.x,mouse.y,0)
            onPositionChanged: mouse => { if (pressed) input.send("drag",mouse.x,mouse.y,0) }
            onReleased: mouse => input.send("up",mouse.x,mouse.y,0)
            onCanceled: input.send("leave",0,0,0)
            onWheel: wheel => input.send("wheel",wheel.x,wheel.y,-wheel.angleDelta.y)
        }
    }
}
