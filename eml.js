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
}, class EmlRenderer extends Gtk.ScrolledWindow {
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
            let [ok, rawContents] = GLib.file_get_contents(path);
            if (!ok) throw new Error('read failed');
            /* Read as binary string: each byte becomes one char.
               This preserves raw byte values for proper charset decoding
               of QP / base64 / 8bit parts later. */
            let rawBytes = rawContents instanceof Uint8Array
                ? rawContents : new Uint8Array(rawContents);
            text = '';
            for (let b = 0; b < rawBytes.length; b++)
                text += String.fromCharCode(rawBytes[b]);
        } catch (e) {
            this._addMessage('Error reading EML file.');
            return;
        }

        let mail = this._parseEml(text);

        let container = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 0,
            visible: true
        });

        /* Header section */
        let headerBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
            visible: true,
            margin_start: 16,
            margin_end: 16,
            margin_top: 14,
            margin_bottom: 14
        });

        /* Subject */
        let subject = mail['subject'] || '(No subject)';
        let subjectLabel = new Gtk.Label({
            label: `<b><big>${GLib.markup_escape_text(this._decodeMime(subject), -1)}</big></b>`,
            use_markup: true,
            xalign: 0,
            visible: true,
            wrap: true,
            wrap_mode: Pango.WrapMode.WORD_CHAR
        });
        headerBox.pack_start(subjectLabel, false, false, 0);

        /* From */
        if (mail['from']) {
            this._addHeaderRow(headerBox, 'From', this._decodeMime(mail['from']));
        }

        /* To */
        if (mail['to']) {
            this._addHeaderRow(headerBox, 'To', this._decodeMime(mail['to']));
        }

        /* Cc */
        if (mail['cc']) {
            this._addHeaderRow(headerBox, 'Cc', this._decodeMime(mail['cc']));
        }

        /* Date */
        if (mail['date']) {
            this._addHeaderRow(headerBox, 'Date', mail['date']);
        }

        /* Attachments */
        let attachments = mail['_attachments'] || [];
        if (attachments.length > 0) {
            this._addHeaderRow(headerBox, 'Attachments',
                attachments.map(a => a.name).join(', '));
        }

        container.pack_start(headerBox, false, false, 0);

        /* Separator */
        let sep = new Gtk.Separator({
            orientation: Gtk.Orientation.HORIZONTAL,
            visible: true
        });
        container.pack_start(sep, false, false, 0);

        /* Body */
        let body = mail['_body'] || '';
        if (body) {
            let bodyLabel = new Gtk.Label({
                label: body,
                xalign: 0,
                yalign: 0,
                visible: true,
                wrap: true,
                wrap_mode: Pango.WrapMode.WORD_CHAR,
                selectable: true,
                margin_start: 16,
                margin_end: 16,
                margin_top: 14,
                margin_bottom: 14
            });
            bodyLabel.get_style_context().add_class('dim-label');
            container.pack_start(bodyLabel, false, false, 0);
        }

        this.add(container);
        this.show_all();
        this._ready = true;
        this.notify('ready');
    }

    _addHeaderRow(container, label, value) {
        let box = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
            visible: true
        });

        let keyLabel = new Gtk.Label({
            label: `<b>${GLib.markup_escape_text(label, -1)}:</b>`,
            use_markup: true,
            xalign: 0,
            yalign: 0,
            visible: true,
            width_chars: 12
        });
        box.pack_start(keyLabel, false, false, 0);

        let valLabel = new Gtk.Label({
            label: value,
            xalign: 0,
            visible: true,
            wrap: true,
            wrap_mode: Pango.WrapMode.WORD_CHAR,
            selectable: true
        });
        valLabel.get_style_context().add_class('dim-label');
        box.pack_start(valLabel, true, true, 0);

        container.pack_start(box, false, false, 0);
    }

    _parseEml(text) {
        /* Unfold continuation lines */
        text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        let unfolded = text.replace(/\n[ \t]+/g, ' ');

        let headerEnd = text.indexOf('\n\n');
        if (headerEnd < 0) headerEnd = text.length;

        let headerText = unfolded.substring(0, unfolded.indexOf('\n\n') >= 0 ? unfolded.indexOf('\n\n') : unfolded.length);
        let bodyRaw = headerEnd + 2 < text.length ? text.substring(headerEnd + 2) : '';

        let mail = { '_attachments': [] };

        /* Parse headers */
        let headerLines = headerText.split('\n');
        for (let line of headerLines) {
            let match = line.match(/^([A-Za-z-]+):\s*(.*)/);
            if (!match) continue;
            let key = match[1].toLowerCase();
            let val = match[2];

            switch (key) {
                case 'subject':
                    mail['subject'] = val;
                    break;
                case 'from':
                    mail['from'] = val;
                    break;
                case 'to':
                    mail['to'] = val;
                    break;
                case 'cc':
                    mail['cc'] = val;
                    break;
                case 'date':
                    mail['date'] = val;
                    break;
                case 'content-type':
                    mail['content-type'] = val;
                    break;
                case 'content-transfer-encoding':
                    mail['content-transfer-encoding'] = val;
                    break;
            }
        }

        /* Parse body — handle multipart and simple */
        let contentType = mail['content-type'] || '';
        let boundaryMatch = contentType.match(/boundary="?([^";\s]+)"?/i);

        if (boundaryMatch) {
            let boundary = boundaryMatch[1];
            this._parseMultipart(mail, bodyRaw, boundary);
        } else {
            /* Simple single-part message */
            let encoding = (mail['content-transfer-encoding'] || '').toLowerCase();
            let charset = this._extractCharset(contentType);
            let decoded = this._decodeBody(bodyRaw, encoding, charset);

            if (contentType.toLowerCase().includes('text/html')) {
                mail['_body'] = this._stripHtml(decoded);
            } else {
                mail['_body'] = decoded;
            }
        }

        /* Truncate body for preview */
        if (mail['_body'] && mail['_body'].length > 5000) {
            mail['_body'] = mail['_body'].substring(0, 5000) + '\n\n[…truncated…]';
        }

        return mail;
    }

    _parseMultipart(mail, bodyRaw, boundary) {
        let parts = bodyRaw.split('--' + boundary);

        for (let part of parts) {
            if (part.trim() === '' || part.trim() === '--') continue;

            let partHeaderEnd = part.indexOf('\n\n');
            if (partHeaderEnd < 0) continue;

            let partHeaders = part.substring(0, partHeaderEnd).replace(/\n[ \t]+/g, ' ');
            let partBody = part.substring(partHeaderEnd + 2).trim();

            let partCt = '';
            let partEncoding = '';
            let partDisposition = '';
            let partFilename = '';

            let lines = partHeaders.split('\n');
            for (let line of lines) {
                let m = line.match(/^([A-Za-z-]+):\s*(.*)/i);
                if (!m) continue;
                let k = m[1].toLowerCase();
                let v = m[2];
                if (k === 'content-type') partCt = v;
                if (k === 'content-transfer-encoding') partEncoding = v.toLowerCase();
                if (k === 'content-disposition') partDisposition = v;
            }

            /* Check for nested multipart */
            let nestedBoundary = partCt.match(/boundary="?([^";\s]+)"?/i);
            if (nestedBoundary) {
                this._parseMultipart(mail, partBody, nestedBoundary[1]);
                continue;
            }

            /* Extract filename if attachment */
            let filenameMatch = (partDisposition + ' ' + partCt)
                .match(/(?:filename|name)="?([^";\n]+)"?/i);
            if (filenameMatch) partFilename = filenameMatch[1].trim();

            let isAttachment = partDisposition.toLowerCase().includes('attachment') ||
                (partFilename && !partCt.toLowerCase().startsWith('text/'));

            if (isAttachment && partFilename) {
                mail['_attachments'].push({ name: this._decodeMime(partFilename) });
                continue;
            }

            /* Extract text body (prefer plain, fallback to html) */
            let partCharset = this._extractCharset(partCt);
            if (partCt.toLowerCase().includes('text/plain') && !mail['_body']) {
                mail['_body'] = this._decodeBody(partBody, partEncoding, partCharset);
            } else if (partCt.toLowerCase().includes('text/html') && !mail['_body']) {
                mail['_body'] = this._stripHtml(this._decodeBody(partBody, partEncoding, partCharset));
            }
        }
    }

    _decodeBody(text, encoding, charset) {
        charset = (charset || 'utf-8').toLowerCase();
        /* Normalize charset aliases */
        if (charset === 'ascii' || charset === 'us-ascii') charset = 'utf-8';

        if (encoding === 'base64') {
            try {
                let clean = text.replace(/\s/g, '');
                let decoded = GLib.base64_decode(clean);
                return new TextDecoder(charset, { fatal: false }).decode(decoded);
            } catch (e) {
                return text;
            }
        }

        if (encoding === 'quoted-printable') {
            return this._decodeQuotedPrintable(text, charset);
        }

        /* No transfer encoding — still may need charset conversion */
        if (charset !== 'utf-8') {
            try {
                let bytes = new Uint8Array(text.length);
                for (let i = 0; i < text.length; i++)
                    bytes[i] = text.charCodeAt(i) & 0xff;
                return new TextDecoder(charset, { fatal: false }).decode(bytes);
            } catch (e) {}
        }

        return text;
    }

    _decodeQuotedPrintable(text, charset) {
        /* Remove soft line breaks */
        text = text.replace(/=\n/g, '');
        /* Decode =XX hex sequences to raw bytes, then interpret with charset */
        let bytes = [];
        let i = 0;
        while (i < text.length) {
            if (text[i] === '=' && i + 2 < text.length &&
                /[0-9A-Fa-f]/.test(text[i+1]) && /[0-9A-Fa-f]/.test(text[i+2])) {
                bytes.push(parseInt(text[i+1] + text[i+2], 16));
                i += 3;
            } else {
                bytes.push(text.charCodeAt(i) & 0xff);
                i++;
            }
        }
        try {
            return new TextDecoder(charset || 'utf-8', { fatal: false }).decode(new Uint8Array(bytes));
        } catch (e) {
            return text;
        }
    }

    _extractCharset(contentType) {
        if (!contentType) return 'utf-8';
        let match = contentType.match(/charset="?([^"\s;]+)"?/i);
        return match ? match[1] : 'utf-8';
    }

    _decodeMime(text) {
        /* Decode RFC 2047 encoded words: =?charset?encoding?text?= */
        return text.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g,
            (match, charset, encoding, encoded) => {
                try {
                    if (encoding.toUpperCase() === 'B') {
                        let decoded = GLib.base64_decode(encoded);
                        return new TextDecoder(charset, { fatal: false }).decode(decoded);
                    } else if (encoding.toUpperCase() === 'Q') {
                        let qp = encoded.replace(/_/g, ' ');
                        qp = qp.replace(/=([0-9A-Fa-f]{2})/g, (m, hex) => {
                            return String.fromCharCode(parseInt(hex, 16));
                        });
                        return qp;
                    }
                } catch (e) {}
                return encoded;
            });
    }

    _stripHtml(html) {
        /* Remove invisible elements entirely */
        let text = html
            .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
            .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
            .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '')
            .replace(/<!--[\s\S]*?-->/g, '');

        /* Convert meaningful block elements to newlines */
        text = text
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/p>/gi, '\n\n')
            .replace(/<\/h[1-6]>/gi, '\n\n')
            .replace(/<\/li>/gi, '\n')
            .replace(/<\/?(?:div|tr|table|section|article|header|footer|blockquote)[^>]*>/gi, '\n');

        /* Remove all remaining tags */
        text = text.replace(/<[^>]+>/g, '');

        /* Decode HTML entities */
        text = text
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&nbsp;/g, ' ')
            .replace(/&shy;/g, '')
            .replace(/&hellip;/g, '…')
            .replace(/&mdash;/g, '—')
            .replace(/&ndash;/g, '–')
            .replace(/&laquo;/g, '«')
            .replace(/&raquo;/g, '»')
            .replace(/&#(\d+);/g, (m, code) => String.fromCharCode(+code))
            .replace(/&#x([0-9A-Fa-f]+);/g, (m, hex) => String.fromCharCode(parseInt(hex, 16)));

        /* Remove zero-width and other invisible unicode chars */
        text = text.replace(/[\u200B\u200C\u200D\uFEFF]/g, '');

        /* Collapse whitespace: trim each line, then collapse blank lines */
        text = text.split('\n').map(l => l.trim()).join('\n');
        text = text.replace(/\n{3,}/g, '\n\n').trim();

        return text;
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

var mimeTypes = ['message/rfc822'];
