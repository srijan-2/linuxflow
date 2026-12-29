// SPDX-License-Identifier: GPL-2.0-or-later
// Turns GNOME's thumbnail strip into named cards. The only file that touches private Shell API.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Thumb from 'resource:///org/gnome/shell/ui/workspaceThumbnail.js';

const CARD_WIDTH = 224; // logical px, at most
const MAX_HEIGHT = 0.14; // of the monitor
const GAP = 4;
const BAR = {width: 24, height: 3};
const MAX_ICONS = 3;
const SLIDE_TIME = 200;
const HIGHLIGHT_TIME = 100;

export class Shelf {
    // actions: {rename(index), delete(index)}, which ask before doing anything destructive
    constructor(workspaces, actions) {
        this._workspaces = workspaces;
        this._actions = actions;
        this._cards = new Map(); // thumbnail -> {caption, bar, drop, badge}, all actors
        this._positions = new WeakMap(); // thumbnail -> last x, for the reorder slide
        this._hover = null; // {thumbnail, text} while something is dragged over a card

        const strip = Main.overview._overview?.controls?._thumbnailsBox;
        const proto = Thumb.ThumbnailsBox?.prototype;
        // a Shell update may move these; then the stock strip simply stays
        if (!strip?._thumbnails || !strip._porthole || !proto?.addThumbnails || !proto._updateShouldShow ||
            !proto.handleDragOver || !proto.acceptDrop || !proto._onLeave) {
            console.warn('Spaces: this GNOME Shell has a different thumbnail strip, cards are off');
            return;
        }
        this._strip = strip;
        this._patch(strip, proto);
    }

    _patch(strip, proto) {
        const shelf = this;
        this._injections = new InjectionManager();
        this._stockScale = strip._maxThumbnailScale;

        this._injections.overrideMethod(proto, 'addThumbnails', original => function (start, count) {
            original.call(this, start, count);
            if (this === strip)
                shelf._decorate();
        });
        this._injections.overrideMethod(proto, 'vfunc_get_preferred_height', original => function (width) {
            if (this !== strip)
                return original.call(this, width);
            this._maxThumbnailScale = shelf._scale();
            return original.call(this, width).map(h => h + shelf._captionHeight());
        });
        this._injections.overrideMethod(proto, 'vfunc_allocate', original => function (box) {
            if (this === strip)
                shelf._allocate(original, box);
            else
                original.call(this, box);
        });

        this._injections.overrideMethod(proto, 'handleDragOver', original => function (source, ...args) {
            if (this !== strip)
                return original.call(this, source, ...args);
            if (source.spacesCard)
                return shelf._overCard(source.spacesCard, args[1]) ? DND.DragMotionResult.MOVE_DROP
                    : DND.DragMotionResult.CONTINUE;

            const result = original.call(this, source, ...args);
            const over = result !== DND.DragMotionResult.CONTINUE && this._thumbnails[this._dropWorkspace];
            shelf._highlight(over || null, name => `${source.metaWindow ? 'Move to' : 'Open in'} ${name}`);
            return result;
        });
        this._injections.overrideMethod(proto, 'acceptDrop', original => function (source, ...args) {
            if (this !== strip)
                return original.call(this, source, ...args);
            if (source.spacesCard)
                return shelf._dropCard(source.spacesCard, args[1]);
            shelf._highlight(null);
            return original.call(this, source, ...args);
        });
        this._injections.overrideMethod(proto, '_onLeave', original => function () {
            original.call(this);
            if (this === strip)
                shelf._highlight(null);
        });
        const clear = () => this._highlight(null);
        Main.overview.connectObject(
            'window-drag-end', clear, 'window-drag-cancelled', clear,
            'item-drag-end', clear, 'item-drag-cancelled', clear, this);
        global.workspace_manager.connectObject(
            'workspaces-reordered', () => (this._slide = true), this);

        // reachable with Ctrl+Alt+Tab, like the panel and the dash
        Main.ctrlAltTabManager.addGroup(strip, 'Workspace cards', 'view-grid-symbolic');

        // the overview caps the strip at monitor height * maxThumbnailScale: leave room for names
        Object.defineProperty(strip, 'maxThumbnailScale', {
            configurable: true,
            get: () => this._scale() + this._captionHeight() / Main.layoutManager.primaryMonitor.height,
        });
        // stock GNOME hides the strip for one or two workspaces
        strip._updateShouldShow = function () {
            if (!this._shouldShow) {
                this._shouldShow = true;
                this.notify('should-show');
            }
        };

        this._decorate();
        strip._updateShouldShow();
        strip.queue_relayout();
    }

    destroy() {
        if (!this._strip)
            return;
        this._injections.clear();
        Main.ctrlAltTabManager.removeGroup(this._strip);
        // GNOME leaves the ghost behind when a drag's source is destroyed under it
        this._ghost?.destroy();
        this._endCardDrag();
        Main.overview.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        for (const thumbnail of [...this._cards.keys()])
            this._drop(thumbnail);
        this._strip._maxThumbnailScale = this._stockScale;
        delete this._strip.maxThumbnailScale;
        delete this._strip._updateShouldShow;
        this._strip._updateShouldShow();
        this._strip.queue_relayout();
        this._strip = null;
    }

    _scale() {
        const monitor = Main.layoutManager.primaryMonitor;
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        return Math.min(CARD_WIDTH * scaleFactor / monitor.width, MAX_HEIGHT);
    }

    // follows the font, so large-text settings are not clipped
    _captionHeight() {
        const [card] = this._cards.values();
        const text = card ? card.caption.get_preferred_height(-1)[1] : 20;
        return GAP + Math.ceil(text) + BAR.height;
    }

    _decorate() {
        for (const thumbnail of this._strip._thumbnails) {
            if (this._cards.has(thumbnail))
                continue;
            const card = {
                caption: new St.Label({
                    style_class: 'spaces-caption', can_focus: true, accessible_role: Atk.Role.PUSH_BUTTON,
                }),
                bar: new St.Widget({style_class: 'spaces-active-bar'}),
                drop: new St.Widget({style_class: 'spaces-drop', opacity: 0}),
                badge: new St.BoxLayout({style_class: 'spaces-badge'}),
            };
            card.caption.clutter_text.x_align = Clutter.ActorAlign.CENTER;
            Object.values(card).forEach(actor => this._strip.add_child(actor));
            this._makeDraggable(card.caption, thumbnail);
            card.caption.connect('key-press-event', (_, event) => this._onKey(thumbnail, event));
            // GNOME's create/delete animation slides and fades the thumbnail: move with it
            for (const actor of [card.caption, card.bar, card.drop, card.badge])
                thumbnail.bind_property('translation-x', actor, 'translation-x', GObject.BindingFlags.SYNC_CREATE);
            for (const actor of [card.caption, card.badge])
                thumbnail.bind_property('opacity', actor, 'opacity', GObject.BindingFlags.SYNC_CREATE);
            thumbnail.connectObject('destroy', () => this._drop(thumbnail), this);
            thumbnail.metaWorkspace.connectObject(
                'window-added', () => this.update(),
                'window-removed', () => this.update(), card.badge);
            this._cards.set(thumbnail, card);
        }
        this.update();
    }

    _drop(thumbnail) {
        const card = this._cards.get(thumbnail);
        const focused = global.stage.get_key_focus() === card.caption;
        this._cards.delete(thumbnail);
        if (this._hover?.thumbnail === thumbnail)
            this._hover = null;
        if (this._dragged === thumbnail) {
            this._ghost?.destroy();
            this._endCardDrag();
        }
        thumbnail.translation_x = 0;
        thumbnail.disconnectObject(this);
        thumbnail.metaWorkspace.disconnectObject(card.badge);
        Object.values(card).forEach(actor => actor.destroy());
        if (focused)
            this._focus(this._workspaces.activeIndex);
    }

    _focus(index) {
        const thumbnail = this._strip?._thumbnails.find(t =>
            this._cards.has(t) && t.metaWorkspace.index() === index);
        this._cards.get(thumbnail)?.caption.grab_key_focus();
    }

    // arrows move between cards, Ctrl+arrows reorder, Enter switches, F2 renames, Delete deletes
    _onKey(thumbnail, event) {
        const ws = this._workspaces;
        if (ws.nameOf(thumbnail.metaWorkspace) === null) // gone, and its card is on its way out
            return Clutter.EVENT_STOP;
        const index = thumbnail.metaWorkspace.index();
        const ctrl = event.get_state() & Clutter.ModifierType.CONTROL_MASK;
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        const arrows = {[Clutter.KEY_Left]: rtl ? 1 : -1, [Clutter.KEY_Right]: rtl ? -1 : 1};
        const symbol = event.get_key_symbol();
        const last = ws.count - 1;

        if (symbol in arrows) {
            const to = Math.max(0, Math.min(last, index + arrows[symbol]));
            if (ctrl)
                ws.move(index, to); // the focused card travels with its workspace
            else
                this._focus(to);
        } else if (symbol === Clutter.KEY_Home) {
            this._focus(0);
        } else if (symbol === Clutter.KEY_End) {
            this._focus(last);
        } else if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter || symbol === Clutter.KEY_space) {
            thumbnail.activate(event.get_time());
        } else if (symbol === Clutter.KEY_F2) {
            this._actions.rename(index);
        } else if (symbol === Clutter.KEY_Delete) {
            if (!(event.get_flags() & Clutter.EventFlags.FLAG_REPEATED)) // one press, one workspace
                this._actions.delete(index);
        } else {
            return Clutter.EVENT_PROPAGATE; // Tab, Esc and typing to search stay GNOME's
        }
        return Clutter.EVENT_STOP;
    }

    // Clutter skips animations started during allocation, so start the slide just after
    _slideHome(thumbnail) {
        global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            if (this._cards.has(thumbnail))
                thumbnail.ease({translation_x: 0, duration: SLIDE_TIME, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            return false;
        });
    }

    // Cards are dragged by their name; dragging inside a card moves the window there.
    _makeDraggable(caption, thumbnail) {
        caption.reactive = true;
        caption.track_hover = true;
        caption._delegate = {
            spacesCard: thumbnail,
            getDragActorSource: () => thumbnail,
            getDragActor: () => {
                this._ghost = new Clutter.Clone({source: thumbnail, width: thumbnail.width, height: thumbnail.height});
                this._ghost.connect('destroy', () => (this._ghost = null));
                return this._ghost;
            },
        };
        const draggable = DND.makeDraggable(caption, {dragActorOpacity: 200});
        // being draggable swallows the strip's click, so a release without a drag switches here
        caption.connect('button-release-event', (_, event) => {
            if (event.get_button() === Clutter.BUTTON_PRIMARY && !this._dragged)
                thumbnail.activate(event.get_time());
            return Clutter.EVENT_STOP;
        });
        draggable.connect('drag-begin', () => {
            this._dragged = thumbnail;
            this._monitor = {
                dragMotion: ({targetActor}) => {
                    if (!this._strip.contains(targetActor))
                        this._highlight(null);
                    return DND.DragMotionResult.CONTINUE;
                },
            };
            DND.addDragMonitor(this._monitor);
        });
        draggable.connect('drag-cancelled', () => this._endCardDrag());
        draggable.connect('drag-end', () => this._endCardDrag());
    }

    _endCardDrag() {
        if (this._monitor)
            DND.removeDragMonitor(this._monitor);
        this._monitor = this._dragged = null;
        this._highlight(null);
    }

    _cardAt(x) {
        return this._strip._thumbnails.find(t => this._cards.has(t) &&
            this._workspaces.nameOf(t.metaWorkspace) !== null && x >= t.x && x <= t.x + t.width);
    }

    _overCard(dragged, x) {
        const target = this._workspaces.active && this._cardAt(x);
        const valid = target && target !== dragged;
        this._highlight(valid ? target : null, () => 'Move here');
        return valid;
    }

    _dropCard(dragged, x) {
        if (!this._overCard(dragged, x))
            return false;
        const target = this._cardAt(x);
        this._highlight(null);
        this._workspaces.move(dragged.metaWorkspace.index(), target.metaWorkspace.index());
        return true;
    }

    // marks the card a drop would land on, and says what would happen
    _highlight(thumbnail, describe) {
        const previous = this._hover?.thumbnail ?? null;
        if (previous === thumbnail)
            return;
        this._hover = thumbnail && {thumbnail, text: describe(this._workspaces.nameOf(thumbnail.metaWorkspace))};
        for (const [t, opacity] of [[previous, 0], [thumbnail, 255]])
            this._cards.get(t)?.drop.ease({opacity, duration: HIGHLIGHT_TIME, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this.update();
    }

    // names, active marker and badges; called whenever any of them may have changed
    update() {
        const ws = this._workspaces;
        for (const [thumbnail, card] of this._cards) {
            const workspace = thumbnail.metaWorkspace;
            const name = ws.nameOf(workspace);
            if (name === null)
                continue; // being removed; it keeps its last look while it slides out

            const index = workspace.index();
            const active = index === ws.activeIndex;
            const windows = workspace.list_windows();
            // per window: GNOME's minimize signal is skipped for windows on other workspaces
            for (const window of windows) {
                window.disconnectObject(card.badge);
                window.connectObject(
                    'notify::minimized', () => this.update(),
                    'notify::on-all-workspaces', () => this.update(), card.badge);
            }
            const minimized = windows
                .filter(w => w.minimized && !w.skip_taskbar && !w.is_on_all_workspaces());
            const pinned = windows
                .some(w => w.is_on_all_workspaces() && !w.is_always_on_all_workspaces() && !w.skip_taskbar);

            card.caption.text = this._hover?.thumbnail === thumbnail ? this._hover.text : name;
            if (active)
                card.caption.add_style_pseudo_class('active');
            else
                card.caption.remove_style_pseudo_class('active');
            card.bar.opacity = active ? 255 : 0;
            this._fillBadge(card.badge, minimized, pinned);

            card.caption.accessible_name = thumbnail.accessible_name = [name, `workspace ${index + 1} of ${ws.count}`,
                active && 'active', minimized.length && `${minimized.length} minimized`, pinned && 'has a pinned window']
                .filter(Boolean).join(', ');
        }
    }

    _fillBadge(badge, windows, pinned) {
        badge.destroy_all_children();
        badge.visible = pinned || windows.length > 0;
        if (pinned)
            badge.add_child(new St.Icon({icon_name: 'view-pin-symbolic', icon_size: 16}));
        const tracker = Shell.WindowTracker.get_default();
        for (const window of windows.slice(0, MAX_ICONS)) {
            badge.add_child(tracker.get_window_app(window)?.create_icon_texture(16) ??
                new St.Icon({icon_name: 'application-x-executable', icon_size: 16}));
        }
        if (windows.length > MAX_ICONS)
            badge.add_child(new St.Label({text: `+${windows.length - MAX_ICONS}`}));
    }

    _allocate(original, box) {
        const strip = this._strip;
        const captionHeight = this._captionHeight();
        const cards = box.copy();
        cards.y2 -= captionHeight;

        // GNOME centres the row assuming cards are maxScale wide, so shrink maxScale to fit
        const n = strip._thumbnails.length;
        const node = strip.get_theme_node();
        const free = node.get_content_box(cards).get_width() - (n - 1) * node.get_length('spacing');
        strip._maxThumbnailScale = Math.min(this._scale(), free / n / strip._porthole.width);
        original.call(strip, cards);
        strip._maxThumbnailScale = this._scale();
        strip.set_allocation(box);

        // the theme's accent, taken from GNOME's own active-workspace ring
        const {red, green, blue} = strip._indicator.get_theme_node().get_border_color(St.Side.TOP);
        const accent = `rgb(${red}, ${green}, ${blue})`;
        const bottom = box.get_height(); // children are strip-local

        for (const thumbnail of strip._thumbnails) {
            const card = this._cards.get(thumbnail);
            if (!card)
                continue;
            const at = thumbnail.get_allocation_box();
            const width = Math.round(at.get_width());
            // after a reorder, start where the card was (mid-slide included) and glide over
            const last = this._positions.get(thumbnail);
            if (this._slide && last !== undefined && last !== at.x1) {
                thumbnail.translation_x += last - at.x1;
                this._slideHome(thumbnail);
            }
            this._positions.set(thumbnail, at.x1);
            const textTop = bottom - captionHeight + GAP;

            card.caption.allocate(rect(at.x1, textTop, width, bottom - BAR.height - textTop));
            card.bar.style = `background-color: ${accent};`;
            card.drop.style = `border-color: ${accent}; background-color: rgba(${red}, ${green}, ${blue}, 0.12);`;
            card.drop.allocate(rect(at.x1, at.y1, width, Math.round(at.get_height())));
            card.bar.allocate(rect(at.x1 + Math.round((width - BAR.width) / 2),
                bottom - BAR.height, BAR.width, BAR.height));

            const [, badgeWidth] = card.badge.get_preferred_width(-1);
            const [, badgeHeight] = card.badge.get_preferred_height(-1);
            card.badge.allocate(rect(at.x1 + width - badgeWidth - GAP,
                bottom - captionHeight - badgeHeight - GAP, badgeWidth, badgeHeight));
        }
        this._slide = false;
    }
}

const rect = (x, y, width, height) =>
    new Clutter.ActorBox({x1: x, y1: y, x2: x + width, y2: y + height});
