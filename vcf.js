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
}, class VcfRenderer extends Gtk.ScrolledWindow {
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
        let text;

        try {
            let [ok, contents] = GLib.file_get_contents(path);
            if (!ok) throw new Error('read failed');
            text = imports.byteArray.toString(contents);
        } catch (e) {
            this._addMessage('Error reading VCF file.');
            return;
        }

        let contacts = this._parseVcf(text);

        if (contacts.length === 0) {
            this._addMessage('No contacts found.');
            return;
        }

        let listBox = new Gtk.ListBox({
            activate_on_single_click: false,
            selection_mode: Gtk.SelectionMode.NONE,
            visible: true
        });
        listBox.get_style_context().add_class('sushi-listbox');

        /* Sort alphabetically by display name */
        contacts.sort((a, b) => {
            let na = (a['_DISPLAY'] || '').toLowerCase();
            let nb = (b['_DISPLAY'] || '').toLowerCase();
            return na.localeCompare(nb);
        });

        let maxItems = 200;
        let truncated = contacts.length > maxItems;
        let items = truncated ? contacts.slice(0, maxItems) : contacts;

        for (let contact of items) {
            let row = this._buildRow(contact);
            if (row)
                listBox.add(row);
        }

        if (truncated) {
            let note = new Gtk.Label({
                label: `Preview limited to ${maxItems} contacts. File contains ${contacts.length}.`,
                visible: true, margin: 12
            });
            note.get_style_context().add_class('dim-label');
            listBox.add(note);
        }

        this.add(listBox);
        this.show_all();
        this._ready = true;
        this.notify('ready');
    }

    _buildRow(contact) {
        let displayName = contact['_DISPLAY'] || '(No name)';
        let org = contact['ORG'] || '';
        let title = contact['TITLE'] || '';
        let role = contact['ROLE'] || '';
        let emails = contact['_EMAILS'] || [];
        let phones = contact['_PHONES'] || [];
        let addresses = contact['_ADDRESSES'] || [];
        let url = contact['URL'] || '';
        let note = contact['NOTE'] || '';
        let categories = contact['CATEGORIES'] || '';

        let outerBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 4,
            visible: true,
            margin_start: 16,
            margin_end: 16,
            margin_top: 10,
            margin_bottom: 10
        });

        /* Header: icon + name + [org/title] */
        let headerBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 10,
            visible: true
        });

        let icon = new Gtk.Image({ icon_name: 'avatar-default-symbolic', pixel_size: 20, visible: true });
        headerBox.pack_start(icon, false, false, 0);

        let nameLabel = new Gtk.Label({
            label: `<b>${GLib.markup_escape_text(displayName, -1)}</b>`,
            use_markup: true,
            xalign: 0,
            visible: true,
            ellipsize: Pango.EllipsizeMode.END
        });
        headerBox.pack_start(nameLabel, true, true, 0);

        /* Categories in header (far right) */
        if (categories) {
            let cats = categories.split(',').map(c => c.trim()).filter(c => c.length > 0);
            let catLabel = new Gtk.Label({
                label: cats.join(', '),
                xalign: 1,
                visible: true
            });
            catLabel.get_style_context().add_class('dim-label');
            headerBox.pack_end(catLabel, false, false, 0);
        }

        outerBox.pack_start(headerBox, false, false, 0);

        /* Org / Title / Role */
        let orgParts = [];
        if (title) orgParts.push(title);
        if (role && role !== title) orgParts.push(role);
        if (org) orgParts.push(org);
        if (orgParts.length > 0) {
            this._addDetailRow(outerBox, 'applications-engineering-symbolic', orgParts.join(' · '));
        }

        /* Email addresses */
        for (let email of emails) {
            this._addDetailRow(outerBox, 'mail-unread-symbolic', email);
        }

        /* Phone numbers */
        for (let phone of phones) {
            this._addDetailRow(outerBox, 'call-start-symbolic', phone);
        }

        /* Addresses */
        for (let addr of addresses) {
            this._addDetailRow(outerBox, 'find-location-symbolic', addr);
        }

        /* URL */
        if (url) {
            this._addDetailRow(outerBox, 'web-browser-symbolic', url);
        }

        /* Note (single line) */
        if (note) {
            let noteText = note.replace(/\\n/g, ' ').replace(/\n/g, ' ').trim();
            if (noteText) {
                let noteLabel = new Gtk.Label({
                    label: noteText,
                    xalign: 0,
                    visible: true,
                    ellipsize: Pango.EllipsizeMode.END,
                    max_width_chars: 80,
                    lines: 1,
                    single_line_mode: true,
                    margin_start: 30
                });
                noteLabel.get_style_context().add_class('dim-label');
                outerBox.pack_start(noteLabel, false, false, 0);
            }
        }

        return outerBox;
    }

    _addDetailRow(container, iconName, text) {
        let box = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
            visible: true,
            margin_start: 30
        });

        let icon = new Gtk.Image({ icon_name: iconName, pixel_size: 14, visible: true });
        box.pack_start(icon, false, false, 0);

        let label = new Gtk.Label({
            label: text,
            xalign: 0,
            visible: true,
            ellipsize: Pango.EllipsizeMode.END
        });
        label.get_style_context().add_class('dim-label');
        box.pack_start(label, true, true, 0);

        container.pack_start(box, false, false, 0);
    }

    _parseVcf(text) {
        /* Unfold continuation lines (RFC 6350 §3.2) */
        text = text.replace(/\r\n[ \t]/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

        let contacts = [];
        let current = null;

        let lines = text.split('\n');

        for (let line of lines) {
            line = line.trimEnd();
            if (!line) continue;

            if (line === 'BEGIN:VCARD') {
                current = { '_EMAILS': [], '_PHONES': [], '_ADDRESSES': [] };
            } else if (line === 'END:VCARD' && current) {
                current['_DISPLAY'] = this._buildDisplayName(current);
                contacts.push(current);
                current = null;
            } else if (current) {
                let colonIdx = line.indexOf(':');
                if (colonIdx < 0) continue;

                let propPart = line.substring(0, colonIdx);
                let value = line.substring(colonIdx + 1);

                /* Strip parameters */
                let semiIdx = propPart.indexOf(';');
                let propName = semiIdx >= 0 ? propPart.substring(0, semiIdx) : propPart;
                let params = semiIdx >= 0 ? propPart.substring(semiIdx + 1) : '';

                propName = propName.toUpperCase();
                value = this._unescapeVcf(value);

                switch (propName) {
                    case 'FN':
                        if (!current['FN'])
                            current['FN'] = value;
                        break;
                    case 'N':
                        if (!current['N'])
                            current['N'] = value;
                        break;
                    case 'ORG':
                        if (!current['ORG'])
                            current['ORG'] = value.replace(/;/g, ', ').replace(/,\s*$/, '');
                        break;
                    case 'TITLE':
                        if (!current['TITLE'])
                            current['TITLE'] = value;
                        break;
                    case 'ROLE':
                        if (!current['ROLE'])
                            current['ROLE'] = value;
                        break;
                    case 'EMAIL':
                        if (value.trim())
                            current['_EMAILS'].push(this._formatTyped(value, params));
                        break;
                    case 'TEL':
                        if (value.trim())
                            current['_PHONES'].push(this._formatTyped(value, params));
                        break;
                    case 'ADR':
                        {
                            let addr = this._formatAddress(value);
                            if (addr)
                                current['_ADDRESSES'].push(addr);
                        }
                        break;
                    case 'URL':
                        if (!current['URL'])
                            current['URL'] = value;
                        break;
                    case 'NOTE':
                        if (!current['NOTE'])
                            current['NOTE'] = value;
                        break;
                    case 'CATEGORIES':
                        if (!current['CATEGORIES'])
                            current['CATEGORIES'] = value;
                        break;
                }
            }
        }

        return contacts;
    }

    _buildDisplayName(contact) {
        if (contact['FN'])
            return contact['FN'];

        if (contact['N']) {
            /* N: Last;First;Middle;Prefix;Suffix */
            let parts = contact['N'].split(';');
            let name = [];
            if (parts[3]) name.push(parts[3]); /* Prefix */
            if (parts[1]) name.push(parts[1]); /* First */
            if (parts[2]) name.push(parts[2]); /* Middle */
            if (parts[0]) name.push(parts[0]); /* Last */
            if (parts[4]) name.push(parts[4]); /* Suffix */
            let result = name.join(' ').trim();
            if (result) return result;
        }

        if (contact['ORG'])
            return contact['ORG'];

        if (contact['_EMAILS'].length > 0)
            return contact['_EMAILS'][0];

        return '';
    }

    _formatTyped(value, params) {
        let type = this._extractType(params);
        if (type)
            return `${value}  (${type})`;
        return value;
    }

    _extractType(params) {
        if (!params) return '';
        let types = [];
        let parts = params.split(';');
        for (let p of parts) {
            if (p.toUpperCase().startsWith('TYPE=')) {
                let vals = p.substring(5).split(',');
                for (let v of vals) {
                    let t = v.trim().toLowerCase();
                    if (t && t !== 'internet' && t !== 'pref')
                        types.push(t.charAt(0).toUpperCase() + t.slice(1));
                }
            }
        }
        return types.join(', ');
    }

    _formatAddress(value) {
        /* ADR: PO Box;Extended;Street;City;Region;PostalCode;Country */
        let parts = value.split(';').map(p => p.trim());
        let meaningful = [];
        /* Street */
        if (parts[2]) meaningful.push(parts[2]);
        /* City + Postal Code */
        let cityParts = [];
        if (parts[5]) cityParts.push(parts[5]);
        if (parts[3]) cityParts.push(parts[3]);
        if (cityParts.length > 0) meaningful.push(cityParts.join(' '));
        /* Region */
        if (parts[4]) meaningful.push(parts[4]);
        /* Country */
        if (parts[6]) meaningful.push(parts[6]);

        return meaningful.join(', ');
    }

    _unescapeVcf(value) {
        return value
            .replace(/\\n/gi, '\n')
            .replace(/\\,/g, ',')
            .replace(/\\;/g, ';')
            .replace(/\\\\/g, '\\');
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

var mimeTypes = ['text/vcard', 'text/x-vcard'];
