const { GLib, GObject, Gio, Gtk } = imports.gi;
const Renderer = imports.ui.renderer;

var Klass = GObject.registerClass({
    Implements: [Renderer.Renderer],
    Properties: {
        'fullscreen': GObject.ParamSpec.boolean('fullscreen', '', '', GObject.ParamFlags.READABLE, false),
        'ready': GObject.ParamSpec.boolean('ready', '', '', GObject.ParamFlags.READABLE, false)
    },
}, class SevenZipRenderer extends Gtk.ScrolledWindow {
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
        this._run7z(file.get_path());
    }

    _run7z(path) {
        try {
            // timeout und head-Limitierung für Performance
            let cmd = `timeout 2s sh -c '7z l "${path}" | head -n 150'`;
            let [success, stdout, stderr, exitStatus] = GLib.spawn_command_line_sync(cmd);

            if (success && stdout && stdout.length > 0) {
                let output = new TextDecoder().decode(stdout);
                let lines = output.split('\n');

                // Wir filtern die Zeilen und sortieren sie für die Hierarchie
                let contentLines = lines.filter(line => {
                    // 7z nutzt Datumsangaben am Zeilenanfang für echte Dateilisten
                    return line.match(/^\d{4}-\d{2}-\d{2}/);
                });

                contentLines.sort((a, b) => {
                    let nameA = a.substring(53).trim();
                    let nameB = b.substring(53).trim();
                    return nameA.localeCompare(nameB);
                });

                contentLines.forEach(line => {
                    this._addHierarchicalRow(line);
                });

                if (lines.length >= 150) {
                    this._addEmptyRow("(Vorschau begrenzt auf die ersten 150 Einträge)");
                }
            } else if (exitStatus === 124) {
                this._addEmptyRow("Archiv zu groß für schnelle Vorschau (Timeout).");
            }
        } catch (e) {
            this._addEmptyRow("Fehler beim Lesen des 7z-Archivs.");
        }

        this.show_all();
        this.isReady();
    }

    _addHierarchicalRow(line) {
        // 7z Spaltenlayout:
        // Date      Time    Attr         Size   Compressed  Name
        // ------------------------------------------------------
        // 2024-01-01 12:00  D....            0            0  Ordnername
        
        let isDirectory = line.substring(20, 25).includes('D');
        let size = line.substring(26, 38).trim();
        let fullPath = line.substring(53).trim();

        if (!fullPath) return;

        let pathParts = fullPath.split('/').filter(p => p.length > 0);
        let name = pathParts[pathParts.length - 1];
        let level = pathParts.length - 1;

        let box = new Gtk.Box({ 
            orientation: Gtk.Orientation.HORIZONTAL, spacing: 12, visible: true,
            margin_start: 16 + (level * 24),
            margin_end: 16, margin_top: 4, margin_bottom: 4
        });
        
        let icon = isDirectory 
            ? new Gtk.Image({ icon_name: "folder", pixel_size: 18, visible: true })
            : new Gtk.Image({ gicon: this._getIconForName(name), pixel_size: 22, visible: true });
        
        let label = new Gtk.Label({ 
            label: isDirectory ? `<b>${name}</b>` : name, 
            use_markup: true, xalign: 0, visible: true, ellipsize: 3 
        });

        box.pack_start(icon, false, false, 0);
        box.pack_start(label, true, true, 0);
        
        if (!isDirectory && size !== "") {
            let sizeLabel = new Gtk.Label({ 
                label: GLib.format_size(parseInt(size) || 0), 
                xalign: 1, visible: true 
            });
            sizeLabel.get_style_context().add_class('dim-label');
            box.pack_end(sizeLabel, false, false, 0);
        }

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
    'application/x-7z-compressed',
    'application/x-rar'
];