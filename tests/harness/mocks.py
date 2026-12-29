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
PROPS = 'org.freedesktop.DBus.Properties'
objects, calls = {}, []


class Object(dbus.service.Object):
    """One path with fixed properties per interface."""

    def __init__(self, path, interfaces):
        super().__init__(bus, path)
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


class Control(dbus.service.Object):
    @dbus.service.method('org.spaces.Mock', in_signature='sssv')
    def Set(self, path, interface, name, value):
        objects[path].change(interface, name, value)

    @dbus.service.method('org.spaces.Mock', out_signature='as')
    def Calls(self):
        return dbus.Array(calls, signature='s')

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
DisplayManager('/org/gnome/DisplayManager/Manager', {'org.gnome.DisplayManager.Manager': {'Version': '46.0'}})
session = dbus.ObjectPath('/org/freedesktop/login1/session/mock')
LoginManager('/org/freedesktop/login1', {f'{LOGIN}.Manager': {'PreparingForSleep': False}})
Object('/org/freedesktop/login1/user/self', {f'{LOGIN}.User': {
    'Display': dbus.Struct(('mock', session), signature='so'),
    'Sessions': dbus.Array([('mock', session)], signature='(so)')}})
LoginSession(session, {f'{LOGIN}.Session': {
    'Active': True, 'Class': 'user', 'Id': 'mock', 'Remote': False, 'State': 'active', 'LockedHint': False}})
UPower('/org/freedesktop/UPower', {'org.freedesktop.UPower': {
    'OnBattery': True, 'LidIsPresent': True, 'LidIsClosed': False, 'DaemonVersion': '1.90'}})
for path in ('battery_mock', 'DisplayDevice'):
    Object(f'/org/freedesktop/UPower/devices/{path}', {'org.freedesktop.UPower.Device': battery()})
Control(bus, '/mock')

open(os.path.join(os.environ['XDG_RUNTIME_DIR'], 'mocks-ready'), 'w').close()
GLib.MainLoop().run()
