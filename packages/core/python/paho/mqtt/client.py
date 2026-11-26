"""paho.mqtt.client for the browser: paho-mqtt 2.1's API over the page's MQTT broker
(src/mqtt/broker.ts, through simlab.bridge). The browser has no sockets and no threads:
connect() reaches the in-page broker whatever the address, and loop_start() runs this
client's callbacks whenever the program waits (time.sleep, another client's loop, ...)."""
import base64
import collections
import time
from typing import NamedTuple

from simlab import bridge

from paho.mqtt.enums import CallbackAPIVersion, MQTTErrorCode, MQTTProtocolVersion
from paho.mqtt.properties import PacketTypes, Properties
from paho.mqtt.reasoncodes import ReasonCode

MQTTv31 = MQTTProtocolVersion.MQTTv31
MQTTv311 = MQTTProtocolVersion.MQTTv311
MQTTv5 = MQTTProtocolVersion.MQTTv5
MQTT_ERR_SUCCESS = MQTTErrorCode.MQTT_ERR_SUCCESS
MQTT_ERR_NO_CONN = MQTTErrorCode.MQTT_ERR_NO_CONN
MQTT_ERR_INVAL = MQTTErrorCode.MQTT_ERR_INVAL
MQTT_CLEAN_START_FIRST_ONLY = 3
QUEUE_LIMIT = 1000  # unread messages kept per client; older ones are dropped

_ERROR_STRINGS = {
    MQTTErrorCode.MQTT_ERR_SUCCESS: 'No error.',
    MQTTErrorCode.MQTT_ERR_INVAL: 'Invalid function arguments provided.',
    MQTTErrorCode.MQTT_ERR_NO_CONN: 'The client is not currently connected.',
    MQTTErrorCode.MQTT_ERR_CONN_LOST: 'The connection was lost.',
}

_clients = {}  # bridge id -> Client
_next_id = 0
_arrived = 0  # MQTT events routed so far (lets a loop wait for new ones)
_noted = set()


def _reset():
    """A run ended or starts: forget clients."""
    for client in list(_clients.values()):
        client._closed()
    _clients.clear()
    _noted.clear()


def _note(text):
    """A notice for the terminal (shown like the runtime's own lines), once per run."""
    if text not in _noted:
        _noted.add(text)
        bridge.send({'op': 'note', 'text': text})


def error_string(mqtt_errno):
    return _ERROR_STRINGS.get(mqtt_errno, 'Unknown error.')


def topic_matches_sub(sub, topic):
    """Whether the subscription filter `sub` matches `topic` (paho's rules)."""
    f = sub.split('/')
    t = topic.split('/')
    if topic.startswith('$') and f[0] in ('+', '#'):
        return False
    for i, level in enumerate(f):
        if level == '#':
            return True
        if i >= len(t):
            return False
        if level != '+' and level != t[i]:
            return False
    return len(f) == len(t)


def _valid_filter(sub):
    if not isinstance(sub, str) or not sub or '\0' in sub:
        return False
    levels = sub.split('/')
    for i, level in enumerate(levels):
        if '#' in level and (level != '#' or i != len(levels) - 1):
            return False
        if '+' in level and level != '+':
            return False
    return True


def _payload_bytes(payload):
    if payload is None:
        return b''
    if isinstance(payload, str):
        return payload.encode('utf-8')
    if isinstance(payload, (bytes, bytearray)):
        return bytes(payload)
    if isinstance(payload, (int, float)):
        return str(payload).encode('ascii')
    raise TypeError('payload must be a string, bytearray, int, float or None.')


class ConnectFlags(NamedTuple):
    session_present: bool


class DisconnectFlags(NamedTuple):
    is_disconnect_packet_from_server: bool


class MQTTMessageInfo:
    def __init__(self, mid):
        self.mid = mid
        self.rc = MQTT_ERR_SUCCESS
        self._published = False

    def __iter__(self):
        return iter((self.rc, self.mid))

    def __getitem__(self, index):
        return (self.rc, self.mid)[index]

    def is_published(self):
        return self._published

    def wait_for_publish(self, timeout=None):
        if self.rc > 0:
            raise RuntimeError(f'Message publish failed: {error_string(self.rc)}')
        bridge.run_background()


class MQTTMessage:
    def __init__(self, mid=0, topic=b''):
        self.timestamp = 0.0
        self.state = 0
        self.dup = False
        self.mid = mid
        self._topic = topic
        self.payload = b''
        self.qos = 0
        self.retain = False
        self.info = MQTTMessageInfo(mid)
        self.properties = None

    @property
    def topic(self):
        return self._topic.decode('utf-8')

    @topic.setter
    def topic(self, value):
        self._topic = value.encode('utf-8') if isinstance(value, str) else value


def _route(event):
    """The bridge hands every MQTT event here the moment it arrives (rclpy never sees them)."""
    global _arrived
    client = _clients.get(event['client'])
    if client is None:
        return  # a client from an earlier run, or already disconnected
    _arrived += 1
    if event['t'] == 'mqtt':
        client._receive(event)
    else:
        client._gone(event['reason'])


bridge.set_sink(('mqtt', 'mqtt_gone'), _route)


def _pump(timeout):
    """Route MQTT events that arrived; wait up to `timeout` s for the first new ones."""
    start = _arrived
    end = time.monotonic() + timeout
    bridge.poll_now()
    while _arrived == start:
        left = end - time.monotonic()
        if left <= 0:
            break
        bridge.idle(min(left, 0.05))  # reads the inbox (routing MQTT here) and runs background loops


class Client:
    def __init__(self, callback_api_version=CallbackAPIVersion.VERSION1, client_id='', clean_session=None,
                 userdata=None, protocol=MQTTv311, transport='tcp', reconnect_on_failure=True, manual_ack=False):
        if not isinstance(callback_api_version, CallbackAPIVersion):
            raise ValueError('Unsupported callback API version: version 2.0 added a callback_api_version, '
                             'see docs/migrations.rst for details')
        if transport not in ('tcp', 'websockets', 'unix'):
            raise ValueError(f'transport must be "websockets", "tcp" or "unix", not {transport}')
        self._api = callback_api_version
        self._client_id = client_id.decode('utf-8') if isinstance(client_id, bytes) else (client_id or '')
        self._userdata = userdata
        self._protocol = protocol
        self._handle = None
        self._connected = False
        self._host = ''
        self._port = 1883
        self._mid = 0
        self._acks = []  # callbacks owed by the network loop (connack, suback, puback ...), in order
        self._inbox = collections.deque()
        self._topic_callbacks = []  # (filter, callback)
        self._background = False
        self.on_connect = None
        self.on_connect_fail = None
        self.on_disconnect = None
        self.on_message = None
        self.on_subscribe = None
        self.on_unsubscribe = None
        self.on_publish = None
        self.on_log = None

    # -- connection -------------------------------------------------------
    def connect(self, host, port=1883, keepalive=60, bind_address='', bind_port=0,
                clean_start=MQTT_CLEAN_START_FIRST_ONLY, properties=None):
        if not host:
            raise ValueError('Invalid host.')
        if port <= 0:
            raise ValueError('Invalid port number.')
        if keepalive < 0:
            raise ValueError('Keepalive must be >=0.')
        self._host, self._port = host, port
        return self.reconnect()

    def connect_async(self, host, port=1883, keepalive=60, bind_address='', bind_port=0,
                      clean_start=MQTT_CLEAN_START_FIRST_ONLY, properties=None):
        return self.connect(host, port, keepalive, bind_address, bind_port, clean_start, properties)

    def reconnect(self):
        global _next_id
        if self._connected:
            self._send_disconnect()
        _next_id += 1
        self._handle = _next_id
        _clients[self._handle] = self
        bridge.send({'op': 'mqtt_connect', 'client': self._handle, 'client_id': self._client_id or f'paho-{self._handle}'})
        self._connected = True
        _note(f"Connected to the browser's MQTT broker (asked for {self._host}:{self._port})")
        self._acks.append(self._fire_connect)
        return MQTT_ERR_SUCCESS

    def disconnect(self, reasoncode=None, properties=None):
        if not self._connected:
            return MQTT_ERR_NO_CONN
        self._send_disconnect()
        self._inbox.clear()  # paho hands out messages as it reads them: nothing unread survives disconnect()
        self._fire_disconnect(from_server=False, v1_rc=MQTT_ERR_SUCCESS)
        return MQTT_ERR_SUCCESS

    def is_connected(self):
        return self._connected

    def user_data_set(self, userdata):
        self._userdata = userdata

    def user_data_get(self):
        return self._userdata

    def will_set(self, topic, payload=None, qos=0, retain=False, properties=None):
        pass  # the browser's broker never loses a client unexpectedly, so a will never fires

    def username_pw_set(self, username, password=None):
        _note('Note: the browser\'s MQTT broker has no accounts; the username and password are ignored.')

    def tls_set(self, *args, **kwargs):
        _note('Note: the browser\'s MQTT broker is inside the page; TLS settings are ignored.')

    def tls_insecure_set(self, value):
        pass

    def enable_logger(self, logger=None):
        pass

    def max_inflight_messages_set(self, inflight):
        pass

    def max_queued_messages_set(self, queue_size):
        return self

    def reconnect_delay_set(self, min_delay=1, max_delay=120):
        pass

    # -- messaging --------------------------------------------------------
    def subscribe(self, topic, qos=0, options=None, properties=None):
        pairs = self._pairs(topic, qos)
        if not self._connected:
            return (MQTT_ERR_NO_CONN, None)
        mid = self._next_mid()
        for t, q in pairs:
            bridge.send({'op': 'mqtt_sub', 'client': self._handle, 'filter': t, 'qos': q})
        granted = [q for _, q in pairs]
        self._acks.append(lambda: self._fire_subscribe(mid, granted))
        return (MQTT_ERR_SUCCESS, mid)

    def unsubscribe(self, topic, properties=None):
        topics = [topic] if isinstance(topic, str) else list(topic)
        if not topics or not all(_valid_filter(t) for t in topics):
            raise ValueError('Invalid topic.')
        if not self._connected:
            return (MQTT_ERR_NO_CONN, None)
        mid = self._next_mid()
        for t in topics:
            bridge.send({'op': 'mqtt_unsub', 'client': self._handle, 'filter': t})
        self._acks.append(lambda: self._fire_unsubscribe(mid, len(topics)))
        return (MQTT_ERR_SUCCESS, mid)

    def publish(self, topic, payload=None, qos=0, retain=False, properties=None):
        if topic is None or len(topic) == 0:
            raise ValueError('Invalid topic.')
        if '+' in topic or '#' in topic:
            raise ValueError('Publish topic cannot contain wildcards.')
        if qos not in (0, 1, 2):
            raise ValueError('Invalid QoS level.')
        data = _payload_bytes(payload)
        info = MQTTMessageInfo(self._next_mid())
        if not self._connected:
            info.rc = MQTT_ERR_NO_CONN
            return info
        op = {'op': 'mqtt_pub', 'client': self._handle, 'topic': topic, 'qos': qos, 'retain': bool(retain)}
        try:
            op['text'] = data.decode('utf-8')
        except UnicodeDecodeError:
            op['b64'] = base64.b64encode(data).decode('ascii')
        bridge.send(op)
        info._published = True
        mid = info.mid
        if self.on_publish is not None:  # a publisher that never loops must not pile up callbacks
            self._acks.append(lambda: self._fire_publish(mid))
        return info

    def message_callback_add(self, sub, callback):
        if not _valid_filter(sub):
            raise ValueError('Invalid subscription filter.')
        self.message_callback_remove(sub)
        self._topic_callbacks.append((sub, callback))

    def message_callback_remove(self, sub):
        self._topic_callbacks = [(s, cb) for s, cb in self._topic_callbacks if s != sub]

    # -- loops ------------------------------------------------------------
    def loop(self, timeout=1.0, max_packets=1):
        if not self._connected and not self._acks and not self._inbox:
            return MQTT_ERR_NO_CONN
        self._dispatch()  # callbacks owed and messages already queued
        if self._connected:
            _pump(timeout)  # then wait for the network, as paho's loop does
            self._dispatch()
        bridge.run_background()
        return MQTT_ERR_SUCCESS

    def loop_forever(self, timeout=1.0, retry_first_connection=False):
        while self._connected or self._acks or self._inbox:
            self.loop(timeout)
        return MQTT_ERR_SUCCESS

    def loop_start(self):
        """Run this client's callbacks whenever the program waits (the browser has no threads)."""
        if self._background:
            return MQTT_ERR_INVAL
        self._background = True
        bridge.add_background(self._background_step)
        return MQTT_ERR_SUCCESS

    def loop_stop(self):
        if not self._background:
            return MQTT_ERR_INVAL
        self._background = False
        bridge.remove_background(self._background_step)
        return MQTT_ERR_SUCCESS

    # -- internals --------------------------------------------------------
    def _next_mid(self):
        self._mid = self._mid % 65535 + 1
        return self._mid

    def _pairs(self, topic, qos):
        if isinstance(topic, tuple):
            pairs = [topic]
        elif isinstance(topic, str):
            pairs = [(topic, qos)]
        elif isinstance(topic, list):
            pairs = [(t, qos) if isinstance(t, str) else tuple(t) for t in topic]
        else:
            raise ValueError('No topic specified, or incorrect topic type.')
        if not pairs:
            raise ValueError('No topic specified, or incorrect topic type.')
        for t, q in pairs:
            if q not in (0, 1, 2):
                raise ValueError('Invalid QoS level.')
            if not _valid_filter(t):
                raise ValueError('Invalid subscription filter.')
        return pairs

    def _send_disconnect(self):
        bridge.send({'op': 'mqtt_disconnect', 'client': self._handle})
        _clients.pop(self._handle, None)
        self._connected = False

    def _closed(self):
        self._connected = False
        self._acks.clear()
        self._inbox.clear()
        if self._background:
            self.loop_stop()

    def _receive(self, event):
        payload = base64.b64decode(event['b64']) if 'b64' in event else event.get('text', '').encode('utf-8')
        msg = MQTTMessage(0, event['topic'].encode('utf-8'))
        msg.payload = payload
        msg.qos = event['qos']
        msg.retain = event['retain']
        msg.timestamp = time.monotonic()
        if len(self._inbox) >= QUEUE_LIMIT:
            self._inbox.popleft()
            bridge.count_dropped(1)
        self._inbox.append(msg)

    def _gone(self, reason):
        _clients.pop(self._handle, None)
        self._connected = False
        if self._protocol == MQTTv5:
            # An MQTT 5 broker says why in a DISCONNECT packet.
            name, code = ('Session taken over', 142) if 'same id' in reason else ('Server shutting down', 139)
            rc = ReasonCode(PacketTypes.DISCONNECT, name, code)
            fire = lambda: self._fire_disconnect(from_server=True, v1_rc=MQTT_ERR_SUCCESS, reason=rc)  # noqa: E731
        else:
            # An MQTT 3.1.1 broker just closes the connection.
            fire = lambda: self._fire_disconnect(from_server=False, v1_rc=MQTTErrorCode.MQTT_ERR_CONN_LOST)  # noqa: E731
        # Called while the bridge reads its inbox: run the callback from the network loop, not here.
        self._acks.append(fire)

    def _background_step(self):
        _pump(0)
        self._dispatch()

    def _dispatch(self):
        while self._acks:
            self._acks.pop(0)()
        while self._inbox:
            msg = self._inbox.popleft()
            matched = [cb for sub, cb in self._topic_callbacks if topic_matches_sub(sub, msg.topic)]
            if matched:
                for callback in matched:
                    callback(self, self._userdata, msg)
            elif self.on_message:
                self.on_message(self, self._userdata, msg)

    def _v2(self):
        return self._api == CallbackAPIVersion.VERSION2

    def _fire_connect(self):
        if not self.on_connect:
            return
        if self._v2():
            self.on_connect(self, self._userdata, ConnectFlags(False), ReasonCode(PacketTypes.CONNACK, 'Success', 0),
                            Properties(PacketTypes.CONNACK))
        elif self._protocol == MQTTv5:
            self.on_connect(self, self._userdata, {'session present': 0}, ReasonCode(PacketTypes.CONNACK, 'Success', 0),
                            Properties(PacketTypes.CONNACK))
        else:
            self.on_connect(self, self._userdata, {'session present': 0}, 0)

    def _fire_subscribe(self, mid, granted):
        if not self.on_subscribe:
            return
        if self._v2():
            codes = [ReasonCode(PacketTypes.SUBACK, f'Granted QoS {q}', q) for q in granted]
            self.on_subscribe(self, self._userdata, mid, codes, Properties(PacketTypes.SUBACK))
        else:
            self.on_subscribe(self, self._userdata, mid, tuple(granted))

    def _fire_unsubscribe(self, mid, count):
        if not self.on_unsubscribe:
            return
        if self._v2():
            codes = [ReasonCode(PacketTypes.UNSUBACK, 'Success', 0) for _ in range(count)]
            self.on_unsubscribe(self, self._userdata, mid, codes, Properties(PacketTypes.UNSUBACK))
        else:
            self.on_unsubscribe(self, self._userdata, mid)

    def _fire_publish(self, mid):
        if not self.on_publish:
            return
        if self._v2():
            self.on_publish(self, self._userdata, mid, ReasonCode(PacketTypes.PUBACK, 'Success', 0),
                            Properties(PacketTypes.PUBACK))
        else:
            self.on_publish(self, self._userdata, mid)

    def _fire_disconnect(self, from_server, v1_rc, reason=None):
        """on_disconnect with paho 2.1's arguments (its _do_on_disconnect)."""
        if not self.on_disconnect:
            return
        if self._v2():
            if reason is None:
                reason = (ReasonCode(PacketTypes.DISCONNECT, 'Normal disconnection', 0) if v1_rc == MQTT_ERR_SUCCESS
                          else ReasonCode(PacketTypes.DISCONNECT, 'Unspecified error', 128))
            self.on_disconnect(self, self._userdata, DisconnectFlags(from_server), reason, Properties(PacketTypes.DISCONNECT))
        elif self._protocol == MQTTv5:
            if from_server:
                self.on_disconnect(self, self._userdata, reason, Properties(PacketTypes.DISCONNECT))
            else:
                self.on_disconnect(self, self._userdata, v1_rc, None)
        else:
            self.on_disconnect(self, self._userdata, v1_rc)


__all__ = ['Client', 'MQTTMessage', 'MQTTMessageInfo', 'CallbackAPIVersion', 'topic_matches_sub', 'error_string',
           'MQTTv31', 'MQTTv311', 'MQTTv5', 'MQTT_ERR_SUCCESS', 'MQTT_ERR_NO_CONN', 'MQTT_ERR_INVAL']
