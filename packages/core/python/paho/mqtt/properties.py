"""MQTT 5 properties: accepted and passed through empty in the browser."""


class PacketTypes:
    CONNECT, CONNACK, PUBLISH, PUBACK, PUBREC, PUBREL, PUBCOMP, SUBSCRIBE, SUBACK, UNSUBSCRIBE, UNSUBACK, \
        PINGREQ, PINGRESP, DISCONNECT, AUTH = range(1, 16)
    WILLMESSAGE = 99


class Properties:
    def __init__(self, packetType):
        self.packetType = packetType

    def isEmpty(self):
        return True

    def json(self):
        return {}

    def __repr__(self):
        return '[]'
