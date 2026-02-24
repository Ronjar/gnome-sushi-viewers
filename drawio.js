const {GLib, GObject, Gio, Gtk, GdkPixbuf} = imports.gi;
const Renderer = imports.ui.renderer;

/* Sushi base window: 800×600.  Subtract chrome (title bar + padding)
   to get the usable content area the image should fit into. */
const MAX_IMG_W = 760;
const MAX_IMG_H = 540;

var Klass = GObject.registerClass({
    Implements: [Renderer.Renderer],
    Properties: {
        fullscreen: GObject.ParamSpec.boolean('fullscreen', '', '',
                                              GObject.ParamFlags.READABLE, false),
        ready: GObject.ParamSpec.boolean('ready', '', '',
                                         GObject.ParamFlags.READABLE, false),
    },
}, class DrawioRenderer extends Gtk.ScrolledWindow {
    get ready() { return !!this._ready; }
    get fullscreen() { return !!this._fullscreen; }

    _init(file) {
        super._init({
            hexpand: true, vexpand: true, visible: true,
            shadow_type: Gtk.ShadowType.NONE
        });
        this.get_style_context().add_class('sushi-scrolledwindow');

        this._renderDrawio(file);
    }

    _renderDrawio(file) {
        let path = file.get_path();

        /* Find drawio binary */
        let drawioCmd = this._findDrawio();
        if (!drawioCmd) {
            this._addMessage('draw.io desktop app not found.\nInstall it to preview .drawio files.');
            return;
        }

        /* Show spinner immediately so the window opens right away */
        this._contentBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            visible: true,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
            margin_start: 16, margin_end: 16,
            margin_top: 16, margin_bottom: 16
        });
        let spinner = new Gtk.Spinner({ visible: true, active: true,
                                        width_request: 32, height_request: 32 });
        let loadLabel = new Gtk.Label({ label: 'Rendering diagram…',
                                        visible: true, margin_top: 12 });
        loadLabel.get_style_context().add_class('dim-label');
        this._contentBox.pack_start(spinner, false, false, 0);
        this._contentBox.pack_start(loadLabel, false, false, 0);
        this.add(this._contentBox);
        this.show_all();

        this._ready = true;
        this.notify('ready');

        /* Prepare temp output path next to source (snap can't access
           ~/.cache, /tmp, or hidden items directly in ~/) */
        let srcDir = GLib.path_get_dirname(path);
        let stamp = GLib.get_monotonic_time();
        let homeDir = GLib.get_home_dir();
        let tmpName = (srcDir === homeDir)
            ? 'sushi-drawio-preview-' + stamp + '.png'
            : '.sushi-drawio-' + stamp + '.png';
        let tmpPath = srcDir + '/' + tmpName;
        this._tmpPath = tmpPath;

        /* Launch export asynchronously */
        this._exportAsync(drawioCmd, path, tmpPath, false);
    }

    _exportAsync(drawioCmd, inputPath, tmpPath, useXvfb) {
        let cmdStr = (useXvfb ? 'xvfb-run -a ' : '')
            + drawioCmd + ' --no-sandbox -x -f png --scale 2'
            + ' -o "' + tmpPath + '" "' + inputPath + '"';

        let [parsed, argv] = GLib.shell_parse_argv(cmdStr);
        if (!parsed) {
            if (!useXvfb)
                this._exportAsync(drawioCmd, inputPath, tmpPath, true);
            else
                this._showError(tmpPath);
            return;
        }

        try {
            let proc = new Gio.Subprocess({
                argv: argv,
                flags: Gio.SubprocessFlags.STDOUT_SILENCE
                     | Gio.SubprocessFlags.STDERR_SILENCE
            });
            proc.init(null);

            proc.wait_async(null, () => {
                if (this._checkOutput(tmpPath)) {
                    this._showImage(tmpPath);
                } else if (!useXvfb) {
                    this._exportAsync(drawioCmd, inputPath, tmpPath, true);
                } else {
                    this._showError(tmpPath);
                }
            });
        } catch (e) {
            if (!useXvfb)
                this._exportAsync(drawioCmd, inputPath, tmpPath, true);
            else
                this._showError(tmpPath);
        }
    }

    _checkOutput(tmpPath) {
        if (!GLib.file_test(tmpPath, GLib.FileTest.EXISTS))
            return false;
        try {
            let info = Gio.File.new_for_path(tmpPath).query_info(
                'standard::size', Gio.FileQueryInfoFlags.NONE, null);
            return info.get_size() > 0;
        } catch (e) { return false; }
    }

    _showImage(tmpPath) {
        try {
            let pixbuf = GdkPixbuf.Pixbuf.new_from_file(tmpPath);

            /* Scale image to fit within the base sushi window (800×600).
               Rendered at --scale 2 for quality, so always needs shrinking. */
            let w = pixbuf.get_width(), h = pixbuf.get_height();
            if (w > MAX_IMG_W || h > MAX_IMG_H) {
                let s = Math.min(MAX_IMG_W / w, MAX_IMG_H / h);
                pixbuf = pixbuf.scale_simple(
                    Math.round(w * s), Math.round(h * s),
                    GdkPixbuf.InterpType.BILINEAR);
            }

            let image = new Gtk.Image({ pixbuf: pixbuf, visible: true });

            /* Replace spinner with image */
            this._contentBox.get_children().forEach(c => this._contentBox.remove(c));
            this._contentBox.pack_start(image, false, false, 0);
            this._contentBox.show_all();
        } catch (e) {
            this._contentBox.get_children().forEach(c => this._contentBox.remove(c));
            let lbl = new Gtk.Label({ label: 'Error loading rendered image.',
                                      visible: true, margin: 20 });
            lbl.get_style_context().add_class('dim-label');
            this._contentBox.pack_start(lbl, false, false, 0);
        }
        try { GLib.unlink(tmpPath); } catch(e) {}
    }

    _showError(tmpPath) {
        try { GLib.unlink(tmpPath); } catch(e) {}
        this._contentBox.get_children().forEach(c => this._contentBox.remove(c));
        let lbl = new Gtk.Label({ label: 'Error rendering draw.io diagram.',
                                  visible: true, margin: 20 });
        lbl.get_style_context().add_class('dim-label');
        this._contentBox.pack_start(lbl, false, false, 0);
    }

    _findDrawio() {
        /* Check common binary names */
        let candidates = ['drawio', 'draw.io'];
        for (let name of candidates) {
            try {
                let [success, stdout] = GLib.spawn_command_line_sync(`which ${name}`);
                if (success && stdout && stdout.length > 0) {
                    return name;
                }
            } catch (e) {}
        }

        /* Check common flatpak */
        try {
            let [success, stdout] = GLib.spawn_command_line_sync(
                'flatpak info com.jgraph.drawio.desktop');
            if (success) {
                return 'flatpak run com.jgraph.drawio.desktop';
            }
        } catch (e) {}

        return null;
    }

    _addMessage(msg) {
        let label = new Gtk.Label({
            label: msg,
            visible: true, margin: 20
        });
        label.get_style_context().add_class('dim-label');
        this.add(label);
        this._ready = true;
        this.notify('ready');
    }

    get moveOnClick() { return false; }
});

var mimeTypes = ['application/x-drawio'];
