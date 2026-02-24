const { GLib, GObject, Gio, Gtk } = imports.gi;
const Renderer = imports.ui.renderer;

var Klass = GObject.registerClass({
    Implements: [Renderer.Renderer],
    Properties: {
        'fullscreen': GObject.ParamSpec.boolean('fullscreen', '', '', GObject.ParamFlags.READABLE, false),
        'ready': GObject.ParamSpec.boolean('ready', '', '', GObject.ParamFlags.READABLE, false)
    },
}, class ZipRenderer extends Gtk.ScrolledWindow {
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
        this._runUnzip(file.get_path());
    }

    _runUnzip(path) {
        try {
            let [success, stdout] = GLib.spawn_command_line_sync(`unzip -l "${path}"`);

            if (success && stdout) {
                let output = Object.values(stdout).map(c => String.fromCharCode(c)).join("");
                let lines = output.split('\n');
                
                let fileLines = lines.slice(3, lines.length - 3).filter(l => l.trim().length > 0);

                fileLines.sort((a, b) => {
                    let pathA = a.trim().split(/\s+/).slice(3).join(" ");
                    let pathB = b.trim().split(/\s+/).slice(3).join(" ");
                    return pathA.localeCompare(pathB);
                });

                fileLines.forEach(line => {
                    this._addHierarchicalRow(line);
                });
            }
        } catch (e) {
            this._addEmptyRow("Error reading archive.");
        }

        this.show_all();
        this.isReady();
    }

    _addHierarchicalRow(line) {
        let parts = line.trim().split(/\s+/);
        if (parts.length < 4) return;

        let sizeInBytes = parts[0];
        let fullPath = parts.slice(3).join(" ");
        
        let pathParts = fullPath.split('/').filter(p => p.length > 0);
        let isDirectory = fullPath.endsWith('/');
        let name = pathParts[pathParts.length - 1];
        let level = pathParts.length - 1;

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
        
        if (!isDirectory) {
            let sizeLabel = new Gtk.Label({ 
                label: GLib.format_size(parseInt(sizeInBytes)), 
                xalign: 1, 
                visible: true 
            });
            sizeLabel.get_style_context().add_class('dim-label');
            box.pack_end(sizeLabel, false, false, 0);
        }

        this._listMode.add(box);
    }

    _getIconForName(filename) {
        let contentType = Gio.content_type_guess(filename, null)[0];
        return Gio.content_type_get_icon(contentType);
    }

    _addEmptyRow(msg) {
        this._listMode.add(new Gtk.Label({ label: msg, visible: true, margin: 20 }));
    }

    get moveOnClick() { return false; }
});

var mimeTypes = ['application/zip', 'application/x-zip-compressed'];