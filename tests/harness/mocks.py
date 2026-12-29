#!/usr/bin/python3
# SPDX-License-Identifier: GPL-2.0-or-later
"""Stand-ins for the system services GNOME Shell talks to, on the test's private system bus.

Tests change them through org.spaces.Mock on /mock: Set(interface, property, value) and Calls().
"""
import os

import dbus
import dbus.server
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
bus = dbus.SystemBus()
session = dbus.SessionBus()  # the test's private one
PROPS = 'org.freedesktop.DBus.Properties'
objects, calls = {}, []


class Object(dbus.service.Object):
    """One path with fixed properties per interface."""

    def __init__(self, path, interfaces, on=None):
        super().__init__(on or bus, path)
        self.path, self.interfaces = path, interfaces
        objects[path] = self

    @dbus.service.method(PROPS, in_signature='ss', out_signature='v')
    def Get(self, interface, name):
        return self.interfaces[interface][name]

    @dbus.service.method(PROPS, in_signature='s', out_signature='a{sv}')
    def GetAll(self, interface):
        return dbus.Dictionary(self.interfaces.get(interface, {}), signature='sv')

    @dbus.service.method(PROPS, in_signature='ssv')
    def Set(self, interface, name, value):
        calls.append(f'{self.path} {name}={value}')
        self.change(interface, name, value)

    @dbus.service.signal(PROPS, signature='sa{sv}as')
    def PropertiesChanged(self, interface, changed, invalidated):
        pass

    def change(self, interface, name, value):
        self.interfaces[interface][name] = value
        self.PropertiesChanged(interface, {name: value}, [])


LOGIN = 'org.freedesktop.login1'


class LoginManager(Object):
    @dbus.service.method(f'{LOGIN}.Manager', in_signature='ssss', out_signature='h')
    def Inhibit(self, what, who, why, mode):
        read, _write = os.pipe()  # the other end stays open, so the lock is "held"
        return dbus.types.UnixFd(read)

    @dbus.service.method(f'{LOGIN}.Manager', in_signature='s', out_signature='o')
    def GetSession(self, _id):
        return dbus.ObjectPath(f'/{LOGIN.replace(".", "/")}/session/mock')

    @dbus.service.method(f'{LOGIN}.Manager', out_signature='a(susso)')
    def ListSessions(self):
        return dbus.Array([], signature='(susso)')

    @dbus.service.signal(f'{LOGIN}.Manager', signature='b')
    def PrepareForSleep(self, before):
        pass


class LoginSession(Object):
    @dbus.service.method(f'{LOGIN}.Session', in_signature='b')
    def SetLockedHint(self, locked):
        calls.append(f'SetLockedHint {bool(locked)}')
        self.change(f'{LOGIN}.Session', 'LockedHint', dbus.Boolean(locked))

    @dbus.service.method(f'{LOGIN}.Session', in_signature='ssu')
    def SetBrightness(self, subsystem, name, value):
        calls.append(f'SetBrightness {value}')

    @dbus.service.signal(f'{LOGIN}.Session')
    def Lock(self):
        pass

    @dbus.service.signal(f'{LOGIN}.Session')
    def Unlock(self):
        pass


class UPower(Object):
    @dbus.service.method('org.freedesktop.UPower', out_signature='ao')
    def EnumerateDevices(self):
        return [dbus.ObjectPath('/org/freedesktop/UPower/devices/battery_mock')]

    @dbus.service.method('org.freedesktop.UPower', out_signature='o')
    def GetDisplayDevice(self):
        return dbus.ObjectPath('/org/freedesktop/UPower/devices/DisplayDevice')


VERIFIER = 'org.gnome.DisplayManager.UserVerifier'
channels = []


class Verifier(dbus.service.Object):
    """GDM's side of one unlock prompt, on a connection of its own. The password is "right"."""

    @dbus.service.method(VERIFIER, in_signature='as')
    def EnableExtensions(self, extensions):
        pass

    @dbus.service.method(VERIFIER, in_signature='ss')
    def BeginVerificationForUser(self, service, user):
        self.ConversationStarted(service)
        self.SecretInfoQuery(service, 'Password:')

    @dbus.service.method(VERIFIER, in_signature='ss')
    def AnswerQuery(self, service, answer):
        calls.append(f'AnswerQuery {answer}')
        if answer == 'right':
            self.VerificationComplete(service)
            objects['/org/freedesktop/login1/session/mock'].Unlock()
        else:
            self.Problem(service, 'Sorry, that didn’t work. Please try again.')
            self.VerificationFailed(service)
            self.ConversationStopped(service)

    @dbus.service.method(VERIFIER)
    def Cancel(self):
        pass

    @dbus.service.signal(VERIFIER, signature='s')
    def ConversationStarted(self, service):
        pass

    @dbus.service.signal(VERIFIER, signature='s')
    def ConversationStopped(self, service):
        pass

    @dbus.service.signal(VERIFIER, signature='ss')
    def SecretInfoQuery(self, service, query):
        pass

    @dbus.service.signal(VERIFIER, signature='ss')
    def Problem(self, service, problem):
        pass

    @dbus.service.signal(VERIFIER, signature='s')
    def VerificationFailed(self, service):
        pass

    @dbus.service.signal(VERIFIER, signature='s')
    def VerificationComplete(self, service):
        pass


class DisplayManager(Object):
    @dbus.service.method('org.gnome.DisplayManager.Manager', in_signature='s', out_signature='s')
    def OpenReauthenticationChannel(self, user):
        channel = dbus.server.Server(f"unix:tmpdir={os.environ['XDG_RUNTIME_DIR']}")
        channel.on_connection_added.append(lambda connection: channels.append(
            Verifier(connection, '/org/gnome/DisplayManager/Session')))
        channels.append(channel)
        return channel.address


# ---- on the private session bus: the user's systemd and the Shell's calendar service ----
SD = 'org.freedesktop.systemd1'
CAL = 'org.gnome.Shell.CalendarServer'
unit_paths, events = {}, {}


def unit_path(name):
    return '/org/freedesktop/systemd1/unit/' + name.replace('.', '_2e').replace('-', '_2d').replace('@', '_40')


class Systemd(Object):
    @dbus.service.method(f'{SD}.Manager', in_signature='asas', out_signature='a(ssssssouso)')
    def ListUnitsByPatterns(self, states, names):
        calls.append('systemd ListUnitsByPatterns')
        found = [(n, objects[p].interfaces[f'{SD}.Unit'], p) for n, p in unit_paths.items() if n in names]
        return dbus.Array([(n, '', 'loaded', u['ActiveState'], u['SubState'], '', dbus.ObjectPath(p), dbus.UInt32(0), '', dbus.ObjectPath('/'))
                           for n, u, p in found], signature='(ssssssouso)')

    subscribers = set()  # like systemd: once per connection

    @dbus.service.method(f'{SD}.Manager', sender_keyword='sender')
    def Subscribe(self, sender=None):
        if sender in self.subscribers:
            raise dbus.DBusException('already subscribed', name=f'{SD}.AlreadySubscribed')
        self.subscribers.add(sender)
        calls.append('systemd Subscribe')

    @dbus.service.method(f'{SD}.Manager', sender_keyword='sender')
    def Unsubscribe(self, sender=None):
        self.subscribers.discard(sender)
        calls.append('systemd Unsubscribe')

    @dbus.service.signal(f'{SD}.Manager', signature='so')
    def UnitNew(self, name, path):
        pass

    @dbus.service.signal(f'{SD}.Manager', signature='so')
    def UnitRemoved(self, name, path):
        pass


class Unit(Object):
    """Reading it makes systemd load it, and if nothing else needs it, drop it again. Whoever reads it because of that
    news is in an endless loop."""

    @dbus.service.method(PROPS, in_signature='s', out_signature='a{sv}')
    def GetAll(self, interface):
        calls.append('systemd unit read')
        name = self.interfaces[f'{SD}.Unit']['Id']
        systemd.UnitNew(name, self.path)
        systemd.UnitRemoved(name, self.path)
        return dbus.Dictionary(self.interfaces[interface], signature='sv')


class CalendarServer(Object):
    @dbus.service.method(CAL, in_signature='xxb')
    def SetTimeRange(self, since, until, force):
        calls.append(f'calendar SetTimeRange {since} {until}')
        self.send([e for e in events.values() if e[3] > since and e[2] < until])

    def send(self, found):
        self.EventsAddedOrUpdated(dbus.Array([(i, s, dbus.Int64(a), dbus.Int64(b), dbus.Dictionary({}, signature='sv'))
                                              for i, s, a, b in found], signature='(ssxxa{sv})'))

    @dbus.service.signal(CAL, signature='a(ssxxa{sv})')
    def EventsAddedOrUpdated(self, found):
        pass

    @dbus.service.signal(CAL, signature='as')
    def EventsRemoved(self, ids):
        pass


systemd = Systemd('/org/freedesktop/systemd1', {f'{SD}.Manager': {}}, session)
calendar = CalendarServer('/org/gnome/Shell/CalendarServer', {CAL: {'HasCalendars': True}}, session)


class Control(dbus.service.Object):
    @dbus.service.method('org.spaces.Mock', in_signature='sssv')
    def Set(self, path, interface, name, value):
        objects[path].change(interface, name, value)

    @dbus.service.method('org.spaces.Mock', out_signature='as')
    def Calls(self):
        return dbus.Array(calls, signature='s')

    @dbus.service.method('org.spaces.Mock', in_signature='sss')
    def Unit(self, name, state, sub):
        """A user unit: a new one appears, a known one changes, an empty state removes it."""
        path = unit_path(name)
        if state == 'touched':  # loaded for a moment only
            systemd.UnitNew(name, path)
            systemd.UnitRemoved(name, path)
        elif not state:
            unit_paths.pop(name, None)
            systemd.UnitRemoved(name, path)
        elif name in unit_paths:
            objects[path].change(f'{SD}.Unit', 'SubState', sub)
            objects[path].change(f'{SD}.Unit', 'ActiveState', state)
        else:
            unit_paths[name] = path
            Unit(path, {f'{SD}.Unit': {'Id': name, 'ActiveState': state, 'SubState': sub}}, session)
            systemd.UnitNew(name, path)

    @dbus.service.method('org.spaces.Mock', in_signature='ssxx')
    def Event(self, ident, summary, start, end):
        """A calendar event; an empty summary removes it."""
        if summary:
            events[ident] = (ident, summary, start, end)
            calendar.send([events[ident]])
        elif events.pop(ident, None):
            calendar.EventsRemoved([ident])

    @dbus.service.method('org.spaces.Mock', in_signature='s')
    def Session(self, signal):
        getattr(objects['/org/freedesktop/login1/session/mock'], {'Lock': 'Lock', 'Unlock': 'Unlock'}[signal])()


def battery():
    return {
        'Type': dbus.UInt32(2), 'State': dbus.UInt32(2), 'Percentage': 72.0, 'IsPresent': True, 'PowerSupply': True,
        'TimeToEmpty': dbus.Int64(9000), 'TimeToFull': dbus.Int64(0), 'IconName': 'battery-level-70-symbolic',
        'WarningLevel': dbus.UInt32(1), 'BatteryLevel': dbus.UInt32(1), 'Energy': 36.0, 'EnergyRate': 9.5,
        'EnergyFull': 50.0, 'EnergyFullDesign': 60.0, 'Model': 'Mock', 'Vendor': '', 'Serial': '', 'NativePath': 'BAT0',
    }


names = [
    dbus.service.BusName(n, bus) for n in
    ('org.gnome.DisplayManager', LOGIN, 'org.freedesktop.UPower', 'org.spaces.Mock')]
names += [dbus.service.BusName(n, session) for n in (SD, CAL)]
for name, state, sub in (('mock.service', 'active', 'running'), ('broken.service', 'failed', 'failed')):
    unit_paths[name] = unit_path(name)
    Unit(unit_paths[name], {f'{SD}.Unit': {'Id': name, 'ActiveState': state, 'SubState': sub}}, session)
DisplayManager('/org/gnome/DisplayManager/Manager', {'org.gnome.DisplayManager.Manager': {'Version': '46.0'}})
login_session = dbus.ObjectPath('/org/freedesktop/login1/session/mock')
LoginManager('/org/freedesktop/login1', {f'{LOGIN}.Manager': {'PreparingForSleep': False}})
Object('/org/freedesktop/login1/user/self', {f'{LOGIN}.User': {
    'Display': dbus.Struct(('mock', login_session), signature='so'),
    'Sessions': dbus.Array([('mock', login_session)], signature='(so)')}})
LoginSession(login_session, {f'{LOGIN}.Session': {
    'Active': True, 'Class': 'user', 'Id': 'mock', 'Remote': False, 'State': 'active', 'LockedHint': False}})
UPower('/org/freedesktop/UPower', {'org.freedesktop.UPower': {
    'OnBattery': True, 'LidIsPresent': True, 'LidIsClosed': False, 'DaemonVersion': '1.90'}})
for path in ('battery_mock', 'DisplayDevice'):
    Object(f'/org/freedesktop/UPower/devices/{path}', {'org.freedesktop.UPower.Device': battery()})
Control(bus, '/mock')

open(os.path.join(os.environ['XDG_RUNTIME_DIR'], 'mocks-ready'), 'w').close()
GLib.MainLoop().run()
