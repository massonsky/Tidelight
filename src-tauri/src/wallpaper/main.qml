import QtQuick
import QtCore
import QtQml.Models
import org.kde.taskmanager as TaskManager
import org.kde.kwindowsystem
import QtWebEngine
import org.kde.plasma.plasmoid

WallpaperItem {
    id: root
    readonly property string base: StandardPaths.writableLocation(StandardPaths.RuntimeLocation) + "/tidelight/"
    property var regions: []
    // Plasma supplies one view per screen, in logical desktop coordinates.
    // No extra windows, grabs, global input hooks or changes to the shell.
    readonly property var monitor: root.Screen
    property string lastHost: ""
    TaskManager.VirtualDesktopInfo { id: desktops }
    TaskManager.ActivityInfo { id: activities }
    TaskManager.TasksModel {
        id: windows
        filterByScreen: true
        filterByVirtualDesktop: true
        filterByActivity: true
        filterHidden: true
        filterMinimized: true
        groupMode: TaskManager.TasksModel.GroupDisabled
        virtualDesktop: desktops.currentDesktop
        activity: activities.currentActivity
        screenGeometry: root.monitor ? Qt.rect(root.monitor.virtualX,root.monitor.virtualY,root.monitor.width,root.monitor.height) : Qt.rect(0,0,0,0)
    }
    component WindowFlags: QtObject {
        required property var model
        readonly property bool full: !!model.IsFullScreen
        readonly property bool maximized: !!model.IsMaximized
    }
    Instantiator {
        id: windowFlags
        model: windows
        delegate: WindowFlags {}
    }
    function publishHost() {
        if (!monitor || scene.loading) return
        const screens = []
        let index = 0
        for (let i = 0; i < Application.screens.length; i++) {
            const s = Application.screens[i]
            screens.push({x:s.virtualX,y:s.virtualY,w:s.width,h:s.height,name:s.name})
            if (s.virtualX === monitor.virtualX && s.virtualY === monitor.virtualY) index = i
        }
        let full = false, covered = false
        if (!KWindowSystem.showingDesktop) {
            for (let j = 0; j < windowFlags.count; j++) {
                const item = windowFlags.objectAt(j) as WindowFlags
                if (!item) continue
                full = full || item.full
                covered = covered || item.maximized
            }
        }
        const host = {screens:screens,index:index,x:monitor.virtualX,y:monitor.virtualY,name:monitor.name}
        const args = JSON.stringify([host,full,covered || full])
        if (lastHost !== args) {
            lastHost = args
            scene.runJavaScript("window.wallpaperHost?.(..." + args + ")")
        }
    }
    Timer {
        interval: 650
        running: root.visible
        repeat: true
        onTriggered: root.publishHost()
    }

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
        onLoadingChanged: function(request) {
            if (request.status === WebEngineView.LoadSucceededStatus) {
                root.lastHost = ""
                root.publishHost()
            }
        }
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
