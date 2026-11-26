"""ROS 2 message, service and action classes for the browser.

They are built from interfaces.json, the registry the page generates from
the official Lyrical .msg/.srv/.action files, so field names, defaults and
constants match real ROS 2. install() adds an importer, so
`from std_msgs.msg import String` works as on real ROS 2. Values are checked
the way rosidl's generated classes check them (an int is not a float), so
code that works here also works on the real robot.
"""
import array
import importlib.abc
import importlib.machinery
import json
import os
import sys

_INT_RANGES = {
    'byte': (0, 255), 'char': (0, 255), 'int8': (-128, 127), 'uint8': (0, 255),
    'int16': (-32768, 32767), 'uint16': (0, 65535), 'int32': (-2**31, 2**31 - 1), 'uint32': (0, 2**32 - 1),
    'int64': (-2**63, 2**63 - 1), 'uint64': (0, 2**64 - 1),
}
_FLOATS = {'float32', 'float64'}
# rosidl's SPECIAL_NESTED_BASIC_TYPES: their sequences are array.array, their fixed arrays numpy arrays.
_TYPECODES = {'float32': 'f', 'float64': 'd', 'int8': 'b', 'uint8': 'B', 'int16': 'h', 'uint16': 'H',
              'int32': 'i', 'uint32': 'I', 'int64': 'q', 'uint64': 'Q'}
_DTYPES = {'float32': 'float32', 'float64': 'float64', 'int8': 'int8', 'uint8': 'uint8', 'int16': 'int16',
           'uint16': 'uint16', 'int32': 'int32', 'uint32': 'uint32', 'int64': 'int64', 'uint64': 'uint64'}


def _numpy():
    import numpy  # loaded by the worker for every program that uses ROS

    return numpy


def _store(base, arr, items):
    """Checked array items as rosidl stores them."""
    if base not in _TYPECODES:
        return items
    if arr['kind'] == 'fixed':
        return _numpy().array(items, dtype=_DTYPES[base])
    return array.array(_TYPECODES[base], items)
_STRINGS = {'string', 'wstring'}
_IDL_NAMES = {'float64': 'double', 'float32': 'float', 'bool': 'boolean'}
_MISSING = object()
_registry = None
_classes = {}


def registry():
    global _registry
    if _registry is None:
        with open(os.path.join(os.path.dirname(__file__), 'interfaces.json'), encoding='utf-8') as f:
            _registry = json.load(f)
    return _registry


def _is_primitive(base):
    return base == 'bool' or base in _STRINGS or base in _FLOATS or base in _INT_RANGES


def _python_name(base):
    if base == 'bool':
        return 'bool'
    if base in _STRINGS:
        return 'str'
    if base in _FLOATS:
        return 'float'
    if base in _INT_RANGES:
        return 'int'
    return base.replace('/', '.')


def _type_string(ftype):
    """rosidl's field type text: double, sequence<double>, double[9], std_msgs/Header."""
    base = ftype['base']
    name = _IDL_NAMES.get(base, base) if _is_primitive(base) else '/'.join(base.split('/')[::2])
    arr = ftype.get('array')
    if not arr:
        return name
    if arr['kind'] == 'fixed':
        return f'{name}[{arr["size"]}]'
    if arr['kind'] == 'bounded':
        return f'sequence<{name}, {arr["max"]}>'
    return f'sequence<{name}>'


def _check_scalar(name, base, value):
    if base == 'bool':
        if isinstance(value, bool):
            return value
    elif base in _STRINGS:
        if isinstance(value, str):
            return value
    elif base in _FLOATS:
        if isinstance(value, float):
            return value
        if isinstance(value, int) and not isinstance(value, bool):
            raise AssertionError(f"The '{name}' field must be of type 'float' (write {value}.0, not {value}: "
                                 'ROS 2 does not turn whole numbers into floats)')
    elif base in _INT_RANGES:
        if isinstance(value, int) and not isinstance(value, bool):
            lo, hi = _INT_RANGES[base]
            if lo <= value <= hi:
                return value
            raise AssertionError(f"The '{name}' field must be an integer in [{lo}, {hi}]")
    elif isinstance(value, message_class(base)):
        return value
    raise AssertionError(f"The '{name}' field must be of type '{_python_name(base)}'")


def _check(name, ftype, value):
    """Check a field value as rosidl does; returns what to store."""
    base = ftype['base']
    arr = ftype.get('array')
    if not arr:
        return _check_scalar(name, base, value)
    code = _TYPECODES.get(base)
    if code and arr['kind'] != 'fixed' and isinstance(value, array.array):
        if value.typecode != code:
            raise AssertionError(f"The '{name}' array.array() must have the type code of '{code}'")
        if arr['kind'] == 'bounded' and len(value) > arr['max']:
            raise AssertionError(f"The '{name}' array.array() must have a size <= {arr['max']}")
        return value
    if code and arr['kind'] == 'fixed' and type(value).__module__ == 'numpy' and type(value).__name__ == 'ndarray':
        if value.dtype != _numpy().dtype(_DTYPES[base]):
            raise AssertionError(f"The '{name}' numpy.ndarray() must have the dtype of 'numpy.{_DTYPES[base]}'")
        if value.size != arr['size']:
            raise AssertionError(f"The '{name}' numpy.ndarray() must have a size of {arr['size']}")
        return value
    if isinstance(value, (bytes, bytearray)) and base in ('uint8', 'byte', 'char'):
        value = list(value)
    sequence = f"The '{name}' field must be a set or sequence and each value of type '{_python_name(base)}'"
    if not isinstance(value, (list, tuple, array.array)):
        hint = ' (use .tolist() for a numpy array)' if type(value).__module__ == 'numpy' else ''
        raise AssertionError(sequence + hint)
    try:
        items = [_check_scalar(name, base, v) for v in value]
    except AssertionError:
        whole = next((v for v in value if base in _FLOATS and isinstance(v, int) and not isinstance(v, bool)), None)
        hint = '' if whole is None else f' (write {whole}.0, not {whole}: ROS 2 does not turn whole numbers into floats)'
        raise AssertionError(sequence + hint) from None
    if arr['kind'] == 'fixed' and len(items) != arr['size']:
        raise AssertionError(f"The '{name}' field must have exactly {arr['size']} elements")
    if arr['kind'] == 'bounded' and len(items) > arr['max']:
        raise AssertionError(f"The '{name}' field must have at most {arr['max']} elements")
    return _store(base, arr, items)


def _scalar_default(base):
    if base == 'bool':
        return False
    if base in _STRINGS:
        return ''
    if base in _FLOATS:
        return 0.0
    if base in _INT_RANGES:
        return 0
    return message_class(base)()


def _new_default(ftype, default):
    arr = ftype.get('array')
    if default is not _MISSING:
        return _store(ftype['base'], arr, list(default)) if isinstance(default, list) else default
    if arr and arr['kind'] == 'fixed':
        return _store(ftype['base'], arr, [_scalar_default(ftype['base']) for _ in range(arr['size'])])
    if arr:
        return _store(ftype['base'], arr, [])
    return _scalar_default(ftype['base'])


def _coerce(ftype, value):
    """A definition default as Python stores it (JSON gives 1 for a float64 default of 1.0)."""
    if ftype['base'] in _FLOATS:
        return [float(v) for v in value] if isinstance(value, list) else float(value)
    return value


def _same(a, b):
    if type(a).__module__ == 'numpy':
        return bool(a.shape == b.shape and (a == b).all()) if hasattr(b, 'shape') else False
    return a == b


def _field_repr(value):
    """As rosidl prints a field: an array.array without its "array('d', ...)" wrapper."""
    if isinstance(value, array.array):
        return repr(value.tolist())
    return repr(value)


class Message:
    """Base class of the generated message classes."""

    __slots__ = ()
    _type = ''
    _fields = ()
    _field_types = {}
    _defaults = {}

    def __init__(self, **kwargs):
        for key in kwargs:
            if key not in self._field_types:
                raise TypeError(self._no_field(key))
        for name, ftype in self._fields:
            if name in kwargs:
                setattr(self, name, kwargs[name])
            else:
                object.__setattr__(self, name, _new_default(ftype, self._defaults.get(name, _MISSING)))

    def __setattr__(self, name, value):
        ftype = self._field_types.get(name)
        if ftype is None:
            raise AttributeError(self._no_field(name))
        object.__setattr__(self, name, _check(name, ftype, value))

    def __eq__(self, other):
        return type(self) is type(other) and all(_same(getattr(self, n), getattr(other, n)) for n in self._field_types)

    __hash__ = None

    def __repr__(self):
        args = ', '.join(f'{n}={_field_repr(getattr(self, n))}' for n in self._field_types)
        return f'{type(self).__module__}.{type(self).__name__}({args})'

    @classmethod
    def get_fields_and_field_types(cls):
        return {name: _type_string(ftype) for name, ftype in cls._fields}

    @classmethod
    def _no_field(cls, key):
        return f"{cls._type} has no field '{key}' (fields: {', '.join(cls._field_types) or 'none'})"


class Service:
    """Base class of the generated service classes (Request and Response are message classes)."""

    _type = ''
    Request = None
    Response = None


class Action:
    """Base class of the generated action classes."""

    _type = ''
    Goal = None
    Result = None
    Feedback = None
    Impl = None


def message_class(full):
    cls = _classes.get(full)
    if cls is None:
        definition = registry()['messages'].get(full)
        if definition is None:
            raise TypeError(f'Unknown message type "{full}"')
        pkg, kind, name = full.split('/')
        fields = tuple((f['name'], f['type']) for f in definition['fields'])
        attrs = {
            '__slots__': tuple(n for n, _ in fields), '__module__': f'{pkg}.{kind}', '__qualname__': name,
            '_type': full, '_fields': fields, '_field_types': dict(fields),
            '_defaults': {f['name']: _coerce(f['type'], f['default']) for f in definition['fields'] if 'default' in f},
        }
        for c in definition['constants']:
            attrs[c['name']] = float(c['value']) if c['type'] in _FLOATS else c['value']
        cls = type(name, (Message,), attrs)
        _classes[full] = cls
    return cls


def service_class(full):
    cls = _classes.get(full)
    if cls is None:
        definition = registry()['services'].get(full)
        if definition is None:
            raise TypeError(f'Unknown service type "{full}"')
        pkg, kind, name = full.split('/')
        cls = type(name, (Service,), {
            '__module__': f'{pkg}.{kind}', '__qualname__': name, '_type': full,
            'Request': message_class(definition['request']), 'Response': message_class(definition['response']),
        })
        _classes[full] = cls
    return cls


def action_class(full):
    cls = _classes.get(full)
    if cls is None:
        definition = registry()['actions'].get(full)
        if definition is None:
            raise TypeError(f'Unknown action type "{full}"')
        pkg, kind, name = full.split('/')
        impl = type('Impl', (), {
            'SendGoalService': service_class(definition['sendGoal']),
            'GetResultService': service_class(definition['getResult']),
            'CancelGoalService': service_class('action_msgs/srv/CancelGoal'),
            'FeedbackMessage': message_class(definition['feedbackMessage']),
            'GoalStatusMessage': message_class('action_msgs/msg/GoalStatusArray'),
        })
        cls = type(name, (Action,), {
            '__module__': f'{pkg}.{kind}', '__qualname__': name, '_type': full,
            'Goal': message_class(definition['goal']), 'Result': message_class(definition['result']),
            'Feedback': message_class(definition['feedback']), 'Impl': impl,
        })
        _classes[full] = cls
    return cls


def interface_class(full):
    kind = full.split('/')[1]
    return action_class(full) if kind == 'action' else service_class(full) if kind == 'srv' else message_class(full)


def to_dict(msg):
    """A message as plain JSON data, for the page."""
    out = {}
    for name, ftype in msg._fields:
        value = getattr(msg, name)
        if _is_primitive(ftype['base']):
            out[name] = (value.tolist() if hasattr(value, 'tolist') else list(value)) if ftype.get('array') else value
        else:
            out[name] = [to_dict(v) for v in value] if ftype.get('array') else to_dict(value)
    return out


def from_dict(cls, data):
    """A message from the page's JSON (already checked and completed there)."""
    msg = cls.__new__(cls)
    for name, ftype in cls._fields:
        value = data.get(name)
        if value is None:
            value = _new_default(ftype, cls._defaults.get(name, _MISSING))
        elif not _is_primitive(ftype['base']):
            sub = message_class(ftype['base'])
            value = [from_dict(sub, v) for v in value] if ftype.get('array') else from_dict(sub, value)
        elif ftype['base'] in _FLOATS:
            value = _store(ftype['base'], ftype['array'], [float(v) for v in value]) if ftype.get('array') else float(value)
        elif ftype.get('array'):
            value = _store(ftype['base'], ftype['array'], value)
        object.__setattr__(msg, name, value)
    return msg


class _Importer(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    """Makes `<pkg>`, `<pkg>.msg`, `<pkg>.srv` and `<pkg>.action` importable for every package in the registry."""

    def find_spec(self, fullname, path=None, target=None):
        parts = fullname.split('.')
        packages = {key.split('/')[0] for table in registry().values() for key in table}
        if parts[0] not in packages:
            return None
        if len(parts) == 1 or (len(parts) == 2 and parts[1] in ('msg', 'srv', 'action')):
            return importlib.machinery.ModuleSpec(fullname, self, is_package=True)
        return None

    def create_module(self, spec):
        return None

    def exec_module(self, module):
        module.__path__ = []
        parts = module.__name__.split('.')
        if len(parts) != 2:
            return
        pkg, kind = parts
        table = registry()['messages' if kind == 'msg' else 'services' if kind == 'srv' else 'actions']
        prefix = f'{pkg}/{kind}/'
        for full in table:
            if full.startswith(prefix):
                setattr(module, full[len(prefix):], interface_class(full))


_importer = _Importer()


def install():
    """Make the ROS interface packages importable (idempotent)."""
    if _importer not in sys.meta_path:
        sys.meta_path.append(_importer)
