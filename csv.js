const {GLib, GObject, Gio, Gtk, Pango} = imports.gi;
const Renderer = imports.ui.renderer;

var Klass = GObject.registerClass({
    Implements: [Renderer.Renderer],
    Properties: {
        fullscreen: GObject.ParamSpec.boolean('fullscreen', '', '',
                                              GObject.ParamFlags.READABLE, false),
        ready: GObject.ParamSpec.boolean('ready', '', '',
                                         GObject.ParamFlags.READABLE, false),
    },
}, class CsvRenderer extends Gtk.ScrolledWindow {
    get ready() { return !!this._ready; }
    get fullscreen() { return !!this._fullscreen; }

    _init(file) {
        super._init({
            hexpand: true, vexpand: true, visible: true,
            shadow_type: Gtk.ShadowType.NONE
        });
        this.get_style_context().add_class('sushi-scrolledwindow');

        this._buildTable(file);
    }

    _buildTable(file) {
        let path = file.get_path();
        let rows;

        try {
            let [ok, contents] = GLib.file_get_contents(path);
            if (!ok) throw new Error('read failed');
            let text = imports.byteArray.toString(contents);
            let sep = this._detectSeparator(text, path);
            rows = this._parseCsv(text, sep);
        } catch (e) {
            let label = new Gtk.Label({
                label: 'Error reading CSV file.',
                visible: true, margin: 20
            });
            label.get_style_context().add_class('dim-label');
            this.add(label);
            this._ready = true;
            this.notify('ready');
            return;
        }

        if (rows.length === 0) {
            let label = new Gtk.Label({
                label: 'Empty file.',
                visible: true, margin: 20
            });
            label.get_style_context().add_class('dim-label');
            this.add(label);
            this._ready = true;
            this.notify('ready');
            return;
        }

        let maxRows = 200;
        let truncated = rows.length > maxRows + 1;
        if (truncated)
            rows = rows.slice(0, maxRows + 1);

        let numCols = Math.max(...rows.map(r => r.length));
        let header = rows[0];
        let dataRows = rows.slice(1);

        let types = new Array(numCols).fill(GObject.TYPE_STRING);
        let store = new Gtk.ListStore();
        store.set_column_types(types);

        let treeView = new Gtk.TreeView({
            model: store,
            visible: true,
            headers_visible: true,
            enable_search: false,
            enable_grid_lines: Gtk.TreeViewGridLines.BOTH
        });

        /* Alternating row colors */
        treeView.set_rules_hint(true);

        for (let i = 0; i < numCols; i++) {
            let title = (header[i] || '').trim() || `Col ${i + 1}`;
            let renderer = new Gtk.CellRendererText({
                ellipsize: Pango.EllipsizeMode.END,
                ypad: 6,
                xpad: 8
            });
            let col = new Gtk.TreeViewColumn({
                title: title,
                resizable: true,
                min_width: 80,
                sort_column_id: i
            });
            col.pack_start(renderer, true);
            col.add_attribute(renderer, 'text', i);
            treeView.append_column(col);
        }

        for (let row of dataRows) {
            let iter = store.append();
            for (let i = 0; i < numCols; i++) {
                store.set_value(iter, i, (row[i] || '').trim());
            }
        }

        this.add(treeView);

        if (truncated) {
            treeView.set_tooltip_text(
                `Preview limited to ${maxRows} rows. File may contain more.`);
        }

        this.show_all();
        this._ready = true;
        this.notify('ready');
    }

    _detectSeparator(text, path) {
        if (path.endsWith('.tsv'))
            return '\t';

        let lines = text.split('\n', 5).filter(l => l.trim().length > 0);
        if (lines.length === 0)
            return ',';

        let candidates = [',', ';', '\t', '|'];
        let best = ',';
        let bestScore = 0;

        for (let sep of candidates) {
            let counts = lines.map(l => l.split(sep).length);
            let consistent = counts.every(c => c === counts[0]) && counts[0] > 1;
            let score = consistent ? counts[0] * 10 : Math.max(...counts);
            if (score > bestScore) {
                bestScore = score;
                best = sep;
            }
        }
        return best;
    }

    _parseCsv(text, sep) {
        let rows = [];
        let row = [];
        let field = '';
        let inQuote = false;
        let i = 0;

        while (i < text.length) {
            let ch = text[i];

            if (inQuote) {
                if (ch === '"') {
                    if (i + 1 < text.length && text[i + 1] === '"') {
                        field += '"';
                        i += 2;
                    } else {
                        inQuote = false;
                        i++;
                    }
                } else {
                    field += ch;
                    i++;
                }
            } else {
                if (ch === '"') {
                    inQuote = true;
                    i++;
                } else if (ch === sep) {
                    row.push(field);
                    field = '';
                    i++;
                } else if (ch === '\n' || ch === '\r') {
                    row.push(field);
                    field = '';
                    if (ch === '\r' && i + 1 < text.length && text[i + 1] === '\n')
                        i++;
                    if (row.some(f => f.length > 0))
                        rows.push(row);
                    row = [];
                    i++;
                } else {
                    field += ch;
                    i++;
                }
            }
        }

        if (field.length > 0 || row.length > 0) {
            row.push(field);
            if (row.some(f => f.length > 0))
                rows.push(row);
        }

        return rows;
    }

    get moveOnClick() { return false; }
});

var mimeTypes = [
    'text/csv',
    'text/tab-separated-values',
];
