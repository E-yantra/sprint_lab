"""paho's ReasonCode: compares equal to its number and to its name."""


class ReasonCode:
    def __init__(self, packetType, aName='Success', identifier=-1):
        self.packetType = packetType
        self.value = 0 if identifier == -1 else identifier
        self._name = aName

    def getName(self):
        return self._name

    def __eq__(self, other):
        if isinstance(other, int):
            return self.value == other
        if isinstance(other, str):
            return self._name == other
        if isinstance(other, ReasonCode):
            return self.value == other.value
        return False

    def __hash__(self):
        return hash(self.value)

    def __int__(self):
        return self.value

    def __lt__(self, other):
        return self.value < int(other)

    def __str__(self):
        return self._name

    def __repr__(self):
        return f'ReasonCode({self.packetType}, {self._name!r})'

    @property
    def is_failure(self):
        return self.value >= 0x80

    def json(self):
        return self._name
