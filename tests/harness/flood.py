#!/usr/bin/python3
# SPDX-License-Identifier: GPL-2.0-or-later
"""A media player that never rests, on the session bus of a test: flood.py NAMES CHANGES_PER_SECOND SECONDS"""
import sys

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

PLAYER, PROPERTIES = 'org.mpris.MediaPlayer2.Player', 'org.freedesktop.DBus.Properties'
names, rate, seconds = map(int, sys.argv[1:])
DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
count = 0


def metadata():
    return dbus.Dictionary({'xesam:title': f'{count} ' + 'word ' * (count % 7), 'xesam:artist': dbus.Array(['artist'], signature='s')}, signature='sv')


class Player(dbus.service.Object):
    @dbus.service.method(PROPERTIES, in_signature='s', out_signature='a{sv}')
    def GetAll(self, _interface):
        return dbus.Dictionary({'PlaybackStatus': 'Playing', 'CanControl': True, 'Metadata': metadata()}, signature='sv')

    @dbus.service.signal(PROPERTIES, signature='sa{sv}as')
    def PropertiesChanged(self, interface, changed, invalidated):
        pass


def tick():
    global count
    count += 1
    player.PropertiesChanged(PLAYER, {'Metadata': metadata()}, [])
    return True


player = Player(bus, '/org/mpris/MediaPlayer2')
owned = [dbus.service.BusName(f'org.mpris.MediaPlayer2.flood{i}', bus) for i in range(names)]
if rate:
    GLib.timeout_add(1000 // rate, tick)
loop = GLib.MainLoop()
GLib.timeout_add_seconds(seconds, loop.quit)
loop.run()
