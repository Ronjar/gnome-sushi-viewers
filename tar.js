const { GLib, GObject, Gio, Gtk } = imports.gi;
const Renderer = imports.ui.renderer;

var Klass = GObject.registerClass({
    Implements: [Renderer.Renderer],
    Properties: {
        'fullscreen': GObject.ParamSpec.boolean('fullscreen', '', '', GObject.ParamFlags.READABLE, false),
        'ready': GObject.ParamSpec.boolean('ready', '', '', GObject.ParamFlags.READABLE, false)
    },
}, class TarRenderer extends Gtk.ScrolledWindow {
    get ready() { return !!this._ready; }
    get fullscreen() { return !!this._fullscreen; }

    isReady() {
        this._ready = true;
        this.notify('ready');
    }

    _init(file) {
        super._init({ 
            hexpand: true, vexpand: true, visible: true,
            shadow_type: Gtk.ShadowType.NONE 
        });

        this.get_style_context().add_class('sushi-scrolledwindow');

        this._listMode = new Gtk.ListBox({
            activate_on_single_click: false,
            selection_mode: Gtk.SelectionMode.NONE,
            visible: true
        });
        this._listMode.get_style_context().add_class('sushi-listbox');

        this.add(this._listMode);
        this._runTar(file.get_path());
    }

    _runTar(path) {
        try {
            let cmd = `timeout 2s sh -c 'tar -tf "${path}" | head -n 100'`;
            
            let [success, stdout, stderr, exitStatus] = GLib.spawn_command_line_sync(cmd);

            if (success && stdout && stdout.length > 0) {
                let output = new TextDecoder().decode(stdout);
                let lines = output.split('\n').filter(l => l.trim().length > 0);

                lines.sort((a, b) => a.localeCompare(b));

                lines.forEach(line => {
                    this._addHierarchicalRow(line.trim());
                });
                
                if (lines.length >= 150) {
                    this._addEmptyRow("(Preview only shows first 100 entries, archive may contain more.)");
                }
            } else if (exitStatus === 124) {
                this._addEmptyRow("Preview timed out. Archive may be too large or complex to display.");
            }
        } catch (e) {
            this._addEmptyRow("Error reading archive.");
        }

        this.show_all();
        this.isReady();
    }

    _addHierarchicalRow(fullPath) {
        let pathParts = fullPath.split('/').filter(p => p.length > 0);
        let isDirectory = fullPath.endsWith('/');
        let name = pathParts[pathParts.length - 1];
        let level = pathParts.length - 1;

        if (!name) return;

        let box = new Gtk.Box({ 
            orientation: Gtk.Orientation.HORIZONTAL, 
            spacing: 12, 
            visible: true,
            margin_start: 16 + (level * 24),
            margin_end: 16,
            margin_top: 4,
            margin_bottom: 4
        });
        
        let icon;
        if (isDirectory) {
            icon = new Gtk.Image({ icon_name: "folder", pixel_size: 18, visible: true });
        } else {
            icon = new Gtk.Image({ gicon: this._getIconForName(name), pixel_size: 22, visible: true });
        }
        
        let label = new Gtk.Label({ 
            label: isDirectory ? `<b>${name}</b>` : name, 
            use_markup: true,
            xalign: 0, 
            visible: true, 
            ellipsize: 3 
        });

        box.pack_start(icon, false, false, 0);
        box.pack_start(label, true, true, 0);

        this._listMode.add(box);
    }

    _getIconForName(filename) {
        let [contentType, _] = Gio.content_type_guess(filename, null);
        return Gio.content_type_get_icon(contentType);
    }

    _addEmptyRow(msg) {
        let label = new Gtk.Label({ label: msg, visible: true, margin: 20 });
        label.get_style_context().add_class('dim-label');
        this._listMode.add(label);
    }

    get moveOnClick() { return false; }
});

var mimeTypes = [
    'application/x-tar',
    'application/x-compressed-tar',
    'application/x-xz-compressed-tar',
    'application/x-gzip',
    'application/x-bzip-compressed-tar'
];