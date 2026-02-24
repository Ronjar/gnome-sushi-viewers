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
}, class IcsRenderer extends Gtk.ScrolledWindow {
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
            this._addMessage('Error reading ICS file.');
            return;
        }

        let components = this._parseIcs(text);

        if (components.length === 0) {
            this._addMessage('No calendar entries found.');
            return;
        }

        let listBox = new Gtk.ListBox({
            activate_on_single_click: false,
            selection_mode: Gtk.SelectionMode.NONE,
            visible: true
        });
        listBox.get_style_context().add_class('sushi-listbox');

        /* Sort: completed todos last, then most recent first, undated last */
        components.sort((a, b) => {
            let aCompleted = (a['_TYPE'] === 'VTODO' && (a['STATUS'] || '').toUpperCase() === 'COMPLETED') ? 1 : 0;
            let bCompleted = (b['_TYPE'] === 'VTODO' && (b['STATUS'] || '').toUpperCase() === 'COMPLETED') ? 1 : 0;
            if (aCompleted !== bCompleted) return aCompleted - bCompleted;

            let da = a['DTSTART'] || a['DUE'] || '';
            let db = b['DTSTART'] || b['DUE'] || '';
            if (!da && !db) return 0;
            if (!da) return 1;
            if (!db) return -1;
            return db.localeCompare(da);
        });

        let maxItems = 200;
        let truncated = components.length > maxItems;
        let items = truncated ? components.slice(0, maxItems) : components;

        for (let comp of items) {
            let row = this._buildRow(comp);
            if (row)
                listBox.add(row);
        }

        if (truncated) {
            let note = new Gtk.Label({
                label: `Preview limited to ${maxItems} entries. File contains ${components.length}.`,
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

    _buildRow(comp) {
        let type = comp['_TYPE'] || 'VEVENT';
        let summary = comp['SUMMARY'] || '(No title)';
        let location = comp['LOCATION'] || '';
        let geo = comp['GEO'] || '';
        let description = comp['DESCRIPTION'] || '';
        let dtstart = comp['DTSTART'] || comp['DUE'] || '';
        let dtend = comp['DTEND'] || '';
        let status = comp['STATUS'] || '';
        let organizer = comp['ORGANIZER'] || '';
        let rrule = comp['RRULE'] || '';
        let categories = comp['CATEGORIES'] || '';

        let isCompleted = (status.toUpperCase() === 'COMPLETED');

        let outerBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 4,
            visible: true,
            margin_start: 16,
            margin_end: 16,
            margin_top: 10,
            margin_bottom: 10,
            opacity: isCompleted ? 0.4 : 1.0
        });

        /* Header line: icon + summary + [categories] + [date] */
        let headerBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 10,
            visible: true
        });

        let iconName = this._iconForType(type);
        let icon = new Gtk.Image({ icon_name: iconName, pixel_size: 20, visible: true });
        headerBox.pack_start(icon, false, false, 0);

        let summaryLabel = new Gtk.Label({
            label: `<b>${GLib.markup_escape_text(summary, -1)}</b>`,
            use_markup: true,
            xalign: 0,
            visible: true,
            ellipsize: Pango.EllipsizeMode.END
        });
        headerBox.pack_start(summaryLabel, true, true, 0);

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

        /* Date/time line (below title, only if available) */
        let dateStr = this._formatDateRange(dtstart, dtend);
        if (dateStr) {
            let detailBox = new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                spacing: 8,
                visible: true,
                margin_start: 30
            });

            let dateIcon = new Gtk.Image({ icon_name: 'x-office-calendar-symbolic', pixel_size: 14, visible: true });
            detailBox.pack_start(dateIcon, false, false, 0);

            let dateLabel = new Gtk.Label({
                label: dateStr,
                xalign: 0,
                visible: true,
                ellipsize: Pango.EllipsizeMode.END
            });
            dateLabel.get_style_context().add_class('dim-label');
            detailBox.pack_start(dateLabel, true, true, 0);

            if (rrule) {
                let recurLabel = new Gtk.Label({
                    label: '🔁 ' + this._formatRRule(rrule),
                    xalign: 1,
                    visible: true
                });
                recurLabel.get_style_context().add_class('dim-label');
                detailBox.pack_end(recurLabel, false, false, 0);
            }

            outerBox.pack_start(detailBox, false, false, 0);
        }

        /* Location (only if available, GEO as fallback) */
        {
            let locText = location;
            if (!locText && geo) {
                let parts = geo.split(';');
                if (parts.length === 2)
                    locText = parts[0].trim() + ', ' + parts[1].trim();
            }

            if (locText) {
                let locBox = new Gtk.Box({
                    orientation: Gtk.Orientation.HORIZONTAL,
                    spacing: 8,
                    visible: true,
                    margin_start: 30
                });
                let locIcon = new Gtk.Image({ icon_name: 'find-location-symbolic', pixel_size: 14, visible: true });
                locBox.pack_start(locIcon, false, false, 0);

                let locLabel = new Gtk.Label({
                    label: locText,
                    xalign: 0,
                    visible: true,
                    ellipsize: Pango.EllipsizeMode.END
                });
                locLabel.get_style_context().add_class('dim-label');
                locBox.pack_start(locLabel, true, true, 0);

                outerBox.pack_start(locBox, false, false, 0);
            }
        }

        /* Description (single line, only if available) */
        if (description) {
            let descText = description.replace(/\\n/g, ' ').replace(/\n/g, ' ').trim();

            if (descText) {
                let descLabel = new Gtk.Label({
                    label: descText,
                    xalign: 0,
                    visible: true,
                    ellipsize: Pango.EllipsizeMode.END,
                    max_width_chars: 80,
                    lines: 1,
                    single_line_mode: true,
                    margin_start: 30
                });
                descLabel.get_style_context().add_class('dim-label');
                outerBox.pack_start(descLabel, false, false, 0);
            }
        }

        return outerBox;
    }

    _iconForType(type) {
        switch (type) {
            case 'VEVENT':  return 'x-office-calendar-symbolic';
            case 'VTODO':   return 'object-select-symbolic';
            case 'VJOURNAL': return 'accessories-text-editor-symbolic';
            case 'VALARM':  return 'alarm-symbolic';
            default:        return 'x-office-calendar-symbolic';
        }
    }

    _typeBadge(type) {
        let text;
        switch (type) {
            case 'VTODO':    text = 'Todo'; break;
            case 'VJOURNAL': text = 'Journal'; break;
            case 'VALARM':   text = 'Alarm'; break;
            case 'VFREEBUSY': text = 'Free/Busy'; break;
            default: return null;
        }
        let label = new Gtk.Label({
            label: text,
            visible: true
        });
        label.get_style_context().add_class('dim-label');
        return label;
    }

    _formatStatus(status) {
        switch (status.toUpperCase()) {
            case 'CONFIRMED':  return '✓ Confirmed';
            case 'TENTATIVE':  return '? Tentative';
            case 'CANCELLED':  return '✗ Cancelled';
            case 'COMPLETED':  return '✓ Completed';
            case 'NEEDS-ACTION': return '⬤ Needs action';
            case 'IN-PROCESS':  return '▶ In progress';
            default: return status;
        }
    }

    _parseIcsDate(raw) {
        if (!raw) return null;

        /* Strip TZID= parameter prefix if present (e.g. DTSTART;TZID=Europe/Berlin:20250315T100000) */
        let val = raw;

        /* All-day date: 20250315 */
        if (/^\d{8}$/.test(val)) {
            let y = val.substring(0, 4);
            let m = val.substring(4, 6);
            let d = val.substring(6, 8);
            return { year: +y, month: +m, day: +d, allDay: true };
        }

        /* Date-time: 20250315T100000 or 20250315T100000Z */
        let match = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/);
        if (match) {
            return {
                year: +match[1], month: +match[2], day: +match[3],
                hour: +match[4], minute: +match[5], second: +match[6],
                allDay: false
            };
        }

        return null;
    }

    _formatDate(parsed) {
        if (!parsed) return '';
        let months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                       'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        let dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

        let dateObj = new Date(parsed.year, parsed.month - 1, parsed.day);
        let dayName = dayNames[dateObj.getDay()];
        let monthName = months[parsed.month - 1];

        let dateStr = `${dayName}, ${parsed.day} ${monthName} ${parsed.year}`;
        if (!parsed.allDay) {
            let hh = String(parsed.hour).padStart(2, '0');
            let mm = String(parsed.minute).padStart(2, '0');
            dateStr += ` ${hh}:${mm}`;
        }
        return dateStr;
    }

    _formatDateRange(startRaw, endRaw) {
        let start = this._parseIcsDate(startRaw);
        let end = this._parseIcsDate(endRaw);

        if (!start) return '';

        let startStr = this._formatDate(start);

        if (!end) return startStr;

        /* Same day? Just show time range */
        if (start.year === end.year && start.month === end.month && start.day === end.day) {
            if (start.allDay) return startStr + ' (all day)';
            let hh = String(end.hour).padStart(2, '0');
            let mm = String(end.minute).padStart(2, '0');
            return `${startStr} – ${hh}:${mm}`;
        }

        return `${startStr}  →  ${this._formatDate(end)}`;
    }

    _formatRRule(rrule) {
        let parts = rrule.split(';');
        let freq = '';
        for (let p of parts) {
            if (p.startsWith('FREQ='))
                freq = p.substring(5);
        }
        switch (freq) {
            case 'DAILY':   return 'Daily';
            case 'WEEKLY':  return 'Weekly';
            case 'MONTHLY': return 'Monthly';
            case 'YEARLY':  return 'Yearly';
            default: return freq || 'Recurring';
        }
    }

    _parseIcs(text) {
        /* Unfold continuation lines (RFC 5545 §3.1) */
        text = text.replace(/\r\n[ \t]/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

        let components = [];
        let stack = [];
        let current = null;

        let lines = text.split('\n');

        for (let line of lines) {
            line = line.trimEnd();
            if (!line) continue;

            if (line === 'BEGIN:VEVENT' || line === 'BEGIN:VTODO' ||
                line === 'BEGIN:VJOURNAL' || line === 'BEGIN:VFREEBUSY') {
                let type = line.substring(6);
                current = { '_TYPE': type };
                stack.push(current);
            } else if (line.startsWith('END:') && current) {
                let finished = stack.pop();
                components.push(finished);
                current = stack.length > 0 ? stack[stack.length - 1] : null;
            } else if (current) {
                /* Parse property: NAME;PARAMS:VALUE */
                let colonIdx = line.indexOf(':');
                if (colonIdx < 0) continue;

                let propPart = line.substring(0, colonIdx);
                let value = line.substring(colonIdx + 1);

                /* Strip parameters (e.g. DTSTART;TZID=...) */
                let semiIdx = propPart.indexOf(';');
                let propName = semiIdx >= 0 ? propPart.substring(0, semiIdx) : propPart;

                /* For dates with TZID, keep just the value */
                if (!current[propName])
                    current[propName] = this._unescapeIcs(value);
            }
        }

        return components;
    }

    _unescapeIcs(value) {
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

var mimeTypes = ['text/calendar'];
