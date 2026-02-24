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
}, class SqliteRenderer extends Gtk.ScrolledWindow {
    get ready() { return !!this._ready; }
    get fullscreen() { return !!this._fullscreen; }

    _init(file) {
        super._init({
            hexpand: true, vexpand: true, visible: true,
            shadow_type: Gtk.ShadowType.NONE
        });
        this.get_style_context().add_class('sushi-scrolledwindow');

        this._buildView(file);
    }

    _buildView(file) {
        let path = file.get_path();

        /* Check sqlite3 is available */
        let [hasIt] = GLib.spawn_command_line_sync('which sqlite3');
        if (!hasIt) {
            this._addMessage('sqlite3 command not found.');
            return;
        }

        /* Get list of tables */
        let tables;
        try {
            tables = this._query(path, ".tables");
            if (!tables) throw new Error('no output');
            /* .tables returns space-separated names, possibly multi-line */
            tables = tables.split(/\s+/).filter(t => t.length > 0);
        } catch (e) {
            this._addMessage('Error reading SQLite database.');
            return;
        }

        if (tables.length === 0) {
            this._addMessage('No tables found.');
            return;
        }

        let container = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 0,
            visible: true
        });

        for (let table of tables) {
            this._addTableSection(container, path, table);
        }

        this.add(container);
        this.show_all();
        this._ready = true;
        this.notify('ready');
    }

    _addTableSection(container, dbPath, tableName) {
        /* Table header with name and row count */
        let rowCount = '';
        try {
            let countResult = this._query(dbPath,
                `SELECT COUNT(*) FROM "${tableName}";`);
            if (countResult)
                rowCount = countResult.trim();
        } catch (e) {}

        let headerBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 10,
            visible: true,
            margin_start: 16,
            margin_end: 16,
            margin_top: 14,
            margin_bottom: 6
        });

        let icon = new Gtk.Image({ icon_name: 'drive-multidisk-symbolic', pixel_size: 16, visible: true });
        headerBox.pack_start(icon, false, false, 0);

        let nameLabel = new Gtk.Label({
            label: `<b>${GLib.markup_escape_text(tableName, -1)}</b>`,
            use_markup: true,
            xalign: 0,
            visible: true
        });
        headerBox.pack_start(nameLabel, true, true, 0);

        if (rowCount) {
            let countLabel = new Gtk.Label({
                label: `${rowCount} rows`,
                xalign: 1,
                visible: true
            });
            countLabel.get_style_context().add_class('dim-label');
            headerBox.pack_end(countLabel, false, false, 0);
        }

        container.pack_start(headerBox, false, false, 0);

        /* Get columns */
        let columns;
        try {
            let pragmaResult = this._query(dbPath,
                `PRAGMA table_info("${tableName}");`);
            if (!pragmaResult || !pragmaResult.trim()) return;
            /* Default output: cid|name|type|notnull|dflt_value|pk */
            let lines = pragmaResult.trim().split('\n');
            columns = lines.map(l => {
                let parts = l.split('|');
                return { name: parts[1] || '', type: parts[2] || '' };
            }).filter(c => c.name);
        } catch (e) {
            return;
        }

        if (columns.length === 0) return;

        /* Get preview rows */
        let maxPreviewRows = 50;
        let dataRows = [];
        try {
            let csvResult = this._queryCsv(dbPath,
                `SELECT * FROM "${tableName}" LIMIT ${maxPreviewRows};`);
            if (csvResult && csvResult.trim()) {
                dataRows = this._parseCsv(csvResult);
            }
        } catch (e) {}

        let numCols = columns.length;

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
        treeView.set_rules_hint(true);

        for (let i = 0; i < numCols; i++) {
            let colTitle = columns[i].name;
            let colType = columns[i].type;
            if (colType)
                colTitle += `  <span size="small" weight="normal">${GLib.markup_escape_text(colType, -1)}</span>`;

            let renderer = new Gtk.CellRendererText({
                ellipsize: Pango.EllipsizeMode.END,
                ypad: 4,
                xpad: 6
            });
            let col = new Gtk.TreeViewColumn({
                resizable: true,
                min_width: 60,
                sort_column_id: i
            });
            col.set_title(columns[i].name);
            /* Use markup for header via widget */
            let headerLabel = new Gtk.Label({
                label: colTitle,
                use_markup: true,
                visible: true
            });
            col.set_widget(headerLabel);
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

        container.pack_start(treeView, false, false, 0);

        /* Separator between tables */
        let sep = new Gtk.Separator({
            orientation: Gtk.Orientation.HORIZONTAL,
            visible: true,
            margin_top: 8
        });
        container.pack_start(sep, false, false, 0);
    }

    _query(dbPath, sql) {
        let cmd = `sqlite3 "${dbPath}" "${sql.replace(/"/g, '\\"')}"`;
        let [success, stdout, stderr, exitStatus] =
            GLib.spawn_command_line_sync(cmd);
        if (!success || exitStatus !== 0) return '';
        return new TextDecoder().decode(stdout);
    }

    _queryCsv(dbPath, sql) {
        /* Use CSV mode + headers off for clean parsing */
        let cmd = `sqlite3 -csv "${dbPath}" "${sql.replace(/"/g, '\\"')}"`;
        let [success, stdout, stderr, exitStatus] =
            GLib.spawn_command_line_sync(cmd);
        if (!success || exitStatus !== 0) return '';
        return new TextDecoder().decode(stdout);
    }

    _parseCsv(text) {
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
                } else if (ch === ',') {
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

var mimeTypes = ['application/vnd.sqlite3', 'application/x-sqlite3'];
