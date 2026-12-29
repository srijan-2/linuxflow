// SPDX-License-Identifier: GPL-2.0-or-later
// Clipboard history: text only, in memory only, never written anywhere, never logged.
// Skips what password managers mark as secret. Event-driven: nothing runs between copies.
import Meta from 'gi://Meta';
import St from 'gi://St';

export const MAX_ENTRIES = 30;
export const MAX_BYTES = 100 * 1024;
const SECRET = 'x-kde-passwordManagerHint';
const encoder = new TextEncoder();

// What was copied last is a secret. Outlives the history, which goes at every screen lock while the clipboard does not.
let secret = false;

export class History {
    constructor() {
        this.entries = []; // newest first
        this._selection = global.display.get_selection();
        this._turn = 0;
        secret ||= St.Clipboard.get_default().get_mimetypes(St.ClipboardType.CLIPBOARD).includes(SECRET);
        this._selection.connectObject('owner-changed', (_, type, source) => {
            if (type === Meta.SelectionType.SELECTION_CLIPBOARD)
                this._copied(source);
        }, this);
    }

    destroy() {
        this._selection.disconnectObject(this);
        this._gone = true;
        this.clear();
    }

    clear() {
        this.entries.length = 0;
    }

    _copied(source) {
        const turn = ++this._turn;
        if (!source)
            return;
        const clipboard = St.Clipboard.get_default();
        const types = clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD);
        // When the app that copied a secret quits, Mutter offers the same text again without the mark.
        // shortcut: what Spaces itself copies right after a secret is not remembered either, both look the same.
        secret = types.includes(SECRET) || secret && source instanceof Meta.SelectionSourceMemory;
        if (secret || !types.some(t => t === 'text/plain' || t.startsWith('text/plain;') || t === 'UTF8_STRING'))
            return;
        clipboard.get_text(St.ClipboardType.CLIPBOARD, (_, text) => {
            if (!this._gone && turn === this._turn) // else this may be the text of the next copy, which could be a secret
                this.add(text);
        });
    }

    add(text) {
        if (typeof text !== 'string' || !text.trim() || encoder.encode(text).length > MAX_BYTES)
            return;
        this.entries = [text, ...this.entries.filter(t => t !== text)].slice(0, MAX_ENTRIES);
    }
}
