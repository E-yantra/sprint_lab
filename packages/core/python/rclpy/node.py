"""rclpy.node.Node for the browser: a member of the page's ROS graph."""
import math

from rcl_interfaces.msg import ParameterDescriptor, SetParametersResult
from simlab import bridge

from rclpy.callback_groups import MutuallyExclusiveCallbackGroup
from rclpy.client import Client
from rclpy.clock import ROSClock
from rclpy.context import get_default_context
from rclpy.exceptions import (
    InvalidParameterException, InvalidParameterValueException, NotInitializedException,
    ParameterAlreadyDeclaredException, ParameterImmutableException, ParameterNotDeclaredException,
    ParameterUninitializedException,
)
from rclpy.logging import RcutilsLogger
from rclpy.parameter import Parameter
from rclpy.parameter_service import ParameterService
from rclpy.publisher import Publisher
from rclpy.qos import qos_profile_services_default, to_qos
from rclpy.service import Service
from rclpy.subscription import Subscription
from rclpy.timer import Rate, Timer


def _check_type(kind, cls):
    if not isinstance(getattr(cls, '_type', None), str):
        raise TypeError(f'Expected a {kind} type such as std_msgs.msg.String, got {cls!r}')


_TYPE_WORD = {0: 'not set', 1: 'bool', 2: 'integer', 3: 'double', 4: 'string', 5: 'byte_array',
              6: 'bool_array', 7: 'integer_array', 8: 'double_array', 9: 'string_array'}


class Node:
    def __init__(self, node_name, *, context=None, cli_args=None, namespace=None, use_global_arguments=True,
                 enable_rosout=True, rosout_qos_profile=None, start_parameter_services=True,
                 parameter_overrides=None, allow_undeclared_parameters=False,
                 automatically_declare_parameters_from_overrides=False, enable_logger_service=False):
        self._context = context or get_default_context()
        if not self._context.ok():
            raise NotInitializedException('cannot create node')
        info = bridge.call('node', name=node_name, namespace=namespace or '/')
        self._handle = info['id']
        self._name = info['name']
        self._namespace = info['namespace']
        self._fqn = info['fqn']
        self.publishers = []
        self.subscriptions = []
        self.timers = []
        self.clients = []
        self.services = []
        self._executor = None
        self._destroyed = False
        self._default_callback_group = MutuallyExclusiveCallbackGroup()
        self._logger = RcutilsLogger(self._fqn[1:].replace('/', '.'), node_handle=self._handle)
        self._clock = ROSClock()
        self._parameters = {}
        self._descriptors = {}
        self._overrides = {p.name: p for p in parameter_overrides or []}
        self._allow_undeclared = allow_undeclared_parameters
        self._on_set_callbacks = []
        self._post_set_callbacks = []
        self.declare_parameter('use_sim_time', True)
        if automatically_declare_parameters_from_overrides:
            for name, param in self._overrides.items():
                if name not in self._parameters:
                    self.declare_parameter(name, param.value)
        if start_parameter_services:
            ParameterService(self)

    @property
    def handle(self):
        return self._handle

    @property
    def context(self):
        return self._context

    @property
    def default_callback_group(self):
        return self._default_callback_group

    @property
    def executor(self):
        return self._executor

    @executor.setter
    def executor(self, new_executor):
        if new_executor is self._executor:
            return
        if self._executor is not None:
            self._executor.remove_node(self)
        if new_executor is not None:
            new_executor.add_node(self)

    def _set_executor(self, executor):
        self._executor = executor

    def get_name(self):
        return self._name

    def get_namespace(self):
        return self._namespace

    def get_fully_qualified_name(self):
        return self._fqn

    def get_logger(self):
        return self._logger

    def get_clock(self):
        return self._clock

    def create_publisher(self, msg_type, topic, qos_profile, *, callback_group=None, event_callbacks=None,
                         qos_overriding_options=None, publisher_class=None):
        _check_type('message', msg_type)
        publisher = Publisher(self, msg_type, topic, to_qos(qos_profile))
        self.publishers.append(publisher)
        return publisher

    def create_subscription(self, msg_type, topic, callback, qos_profile, *, callback_group=None,
                            event_callbacks=None, qos_overriding_options=None, raw=False):
        _check_type('message', msg_type)
        subscription = Subscription(self, msg_type, topic, callback, to_qos(qos_profile),
                                    callback_group or self._default_callback_group, raw)
        self.subscriptions.append(subscription)
        return subscription

    def create_timer(self, timer_period_sec, callback, callback_group=None, clock=None, autostart=True):
        timer = Timer(callback, callback_group or self._default_callback_group, int(float(timer_period_sec) * 1e9),
                      clock or self._clock, autostart=autostart, node=self)
        self.timers.append(timer)
        return timer

    def create_rate(self, frequency, clock=None):
        return Rate(frequency, clock or self._clock, self._context, node=self)

    def create_client(self, srv_type, srv_name, *, qos_profile=qos_profile_services_default, callback_group=None):
        _check_type('service', srv_type)
        client = Client(self, srv_type, srv_name, callback_group or self._default_callback_group, qos_profile)
        self.clients.append(client)
        return client

    def create_service(self, srv_type, srv_name, callback, *, qos_profile=qos_profile_services_default,
                       callback_group=None):
        _check_type('service', srv_type)
        service = Service(self, srv_type, srv_name, callback, callback_group or self._default_callback_group, qos_profile)
        self.services.append(service)
        return service

    def destroy_client(self, client):
        return self._drop(self.clients, client)

    def destroy_service(self, service):
        return self._drop(self.services, service)

    def destroy_publisher(self, publisher):
        return self._drop(self.publishers, publisher)

    def destroy_subscription(self, subscription):
        return self._drop(self.subscriptions, subscription)

    def destroy_timer(self, timer):
        if timer in self.timers:
            self.timers.remove(timer)
            timer.cancel()
            return True
        return False

    def destroy_rate(self, rate):
        rate.destroy()

    def destroy_node(self):
        if self._destroyed:
            return
        self._destroyed = True
        for entity in self.publishers + self.subscriptions + self.clients + self.services:
            entity._destroy(remote=False)
        self.publishers.clear()
        self.subscriptions.clear()
        self.clients.clear()
        self.services.clear()
        self.timers.clear()
        if self._executor is not None:
            self._executor.remove_node(self)
        bridge.call('destroy_node', node=self._handle)

    def get_topic_names_and_types(self, no_demangle=False):
        return [(name, list(types)) for name, types in bridge.call('topics')]

    def get_service_names_and_types(self):
        return [(name, list(types)) for name, types in bridge.call('services')]

    def get_node_names(self):
        return [name for name, _ in bridge.call('nodes')]

    def get_node_names_and_namespaces(self):
        return [(name, ns) for name, ns in bridge.call('nodes')]

    def count_publishers(self, topic_name):
        return bridge.call('count', node=self._handle, topic=topic_name, kind='publishers')

    def count_subscribers(self, topic_name):
        return bridge.call('count', node=self._handle, topic=topic_name, kind='subscribers')

    def declare_parameter(self, name, value=None, descriptor=None, ignore_override=False):
        # As Lyrical's rclpy: a bare name is passed on alone, so declare_parameters refuses it.
        args = (name,) if value is None and descriptor is None else (name, value, descriptor or ParameterDescriptor())
        return self.declare_parameters('', [args], ignore_override)[0]

    def declare_parameters(self, namespace, parameters, ignore_override=False):
        declared = []
        for item in parameters:
            item = tuple(item)
            name = item[0]
            value = item[1] if len(item) > 1 else None
            descriptor = item[2] if len(item) > 2 else ParameterDescriptor()
            full = f'{namespace}.{name}' if namespace else name
            if not full:
                raise InvalidParameterException(full)
            if len(item) == 1:
                raise TypeError(
                    f"when declaring parameter named '{full}', "
                    'declaring a parameter only providing its name is not allowed. '
                    'You have to either:\n'
                    '\t- Pass a name and a default value different to "PARAMETER NOT SET"'
                    ' (and optionally a descriptor).\n'
                    '\t- Pass a name and a parameter type.\n'
                    '\t- Pass a name and a descriptor with `dynamic_typing=True')
            descriptor = descriptor or ParameterDescriptor()
            if isinstance(value, Parameter.Type):
                if value == Parameter.Type.NOT_SET:
                    raise ValueError(f'Cannot declare parameter {{{full}}} as statically typed of type NOT_SET')
                if descriptor.dynamic_typing:
                    raise ValueError(f'When declaring parameter {{{full}}} passing a descriptor with'
                                     '`dynamic_typing=True` is not allowed when the parameter type is provided')
            elif not descriptor.dynamic_typing and Parameter(full, value=value).type_ == Parameter.Type.NOT_SET:
                raise ValueError('Cannot declare a statically typed parameter with default value '
                                 'of type PARAMETER_NOT_SET')
            if full in self._parameters:
                raise ParameterAlreadyDeclaredException([full])
            if not ignore_override and full in self._overrides:
                value = self._overrides[full].value
            if isinstance(value, Parameter.Type):
                # Typed but uninitialized: unset until someone sets a value of that type.
                declared_type, param = value, Parameter(full, Parameter.Type.NOT_SET, None)
            else:
                param = Parameter(full, value=value)
                declared_type = param.type_
            descriptor.name = full
            if not descriptor.dynamic_typing:
                descriptor.type = declared_type.value
            reason = _range_check(param, descriptor)
            result = (SetParametersResult(successful=False, reason=reason) if reason
                      else self._check_with_callbacks([param]))
            if not result.successful:
                raise InvalidParameterValueException(full, param.value, result.reason)
            self._parameters[full] = param
            self._descriptors[full] = descriptor
            declared.append(param)
        self._after_set(declared)
        return declared

    def undeclare_parameter(self, name):
        if name not in self._parameters:
            raise ParameterNotDeclaredException(name)
        if self._descriptors[name].read_only:
            raise ParameterImmutableException(name)
        del self._parameters[name]
        del self._descriptors[name]

    def has_parameter(self, name):
        return name in self._parameters

    def get_parameter(self, name):
        if name in self._parameters:
            param = self._parameters[name]
            if param.type_ == Parameter.Type.NOT_SET and not self._descriptors[name].dynamic_typing:
                raise ParameterUninitializedException(name)
            return param
        if self._allow_undeclared:
            return Parameter(name, Parameter.Type.NOT_SET, None)
        raise ParameterNotDeclaredException(name)

    def get_parameter_or(self, name, alternative_value=None):
        if alternative_value is None:
            alternative_value = Parameter(name, Parameter.Type.NOT_SET)
        return self._parameters.get(name, alternative_value)

    def get_parameters(self, names):
        return [self.get_parameter(n) for n in names]

    def get_parameters_by_prefix(self, prefix):
        start = f'{prefix}.' if prefix else ''
        return {n[len(start):]: p for n, p in self._parameters.items() if n.startswith(start)}

    def describe_parameter(self, name):
        if name not in self._descriptors:
            raise ParameterNotDeclaredException(name)
        return self._descriptors[name]

    def describe_parameters(self, names):
        return [self.describe_parameter(n) for n in names]

    def set_parameters(self, parameter_list):
        return [self._set([p]) for p in parameter_list]

    def set_parameters_atomically(self, parameter_list):
        return self._set(list(parameter_list))

    def add_on_set_parameters_callback(self, callback):
        self._on_set_callbacks.insert(0, callback)

    def remove_on_set_parameters_callback(self, callback):
        self._on_set_callbacks.remove(callback)

    def add_post_set_parameters_callback(self, callback):
        self._post_set_callbacks.insert(0, callback)

    def remove_post_set_parameters_callback(self, callback):
        self._post_set_callbacks.remove(callback)

    def _set(self, params):
        for p in params:
            if p.name not in self._parameters and not self._allow_undeclared:
                raise ParameterNotDeclaredException(p.name)
        for p in params:
            reason = self._static_check(p)
            if reason:
                return SetParametersResult(successful=False, reason=reason)
        result = self._check_with_callbacks(params)
        if not result.successful:
            return result
        for p in params:
            self._parameters[p.name] = p
            self._descriptors.setdefault(p.name, ParameterDescriptor(name=p.name, type=p.type_.value))
        self._after_set(params)
        return result

    def _static_check(self, param):
        descriptor = self._descriptors.get(param.name)
        if descriptor is None:
            return None
        if descriptor.read_only:
            return f'Trying to set a read-only parameter: {param.name}.'
        expected = descriptor.type
        if not descriptor.dynamic_typing and expected != 0 and param.type_.value != expected:
            return (f'Wrong parameter type, parameter {{{param.name}}} is of type {{{_TYPE_WORD[expected]}}}, '
                    f'setting it to {{{_TYPE_WORD[param.type_.value]}}} is not allowed.')
        return _range_check(param, descriptor)

    def _check_with_callbacks(self, params):
        for callback in self._on_set_callbacks:
            result = callback(params)
            if not isinstance(result, SetParametersResult):
                raise TypeError('on-set-parameters callbacks must return an rcl_interfaces.msg.SetParametersResult')
            if not result.successful:
                return result
        return SetParametersResult(successful=True)

    def _after_set(self, params):
        for p in params:
            if p.name == 'use_sim_time' and p.type_ == Parameter.Type.BOOL:
                self._clock._set_ros_time_is_active(p.value)
        if params:
            for callback in self._post_set_callbacks:
                callback(params)

    def _incoming(self):
        """Entities that queue input for the executor."""
        return self.subscriptions + self.services

    def _drop(self, table, entity):
        if entity not in table:
            return False
        table.remove(entity)
        entity._destroy()
        return True


PARAM_REL_TOL = 1e-6


def _range_check(param, descriptor):
    """The descriptor's integer or floating-point range, as rclpy applies it; the reason it fails, or None."""
    if param.type_ == Parameter.Type.INTEGER and descriptor.integer_range:
        r = descriptor.integer_range[0]
        low, high = min(r.from_value, r.to_value), max(r.from_value, r.to_value)
        if param.value in (low, high):  # values on the edge are always OK
            return None
        if not low < param.value < high:
            return f'Parameter {param.name} out of range. Min: {low}, Max: {high}, value: {param.value}'
        if r.step != 0 and (param.value - low) % r.step != 0:
            return (f'The parameter value for {param.name} is not a valid step. '
                    f'Min: {low}, max: {high}, value: {param.value}, step: {r.step}')
    if param.type_ == Parameter.Type.DOUBLE and descriptor.floating_point_range:
        r = descriptor.floating_point_range[0]
        low, high = min(r.from_value, r.to_value), max(r.from_value, r.to_value)
        if math.isclose(param.value, low, rel_tol=PARAM_REL_TOL) or math.isclose(param.value, high, rel_tol=PARAM_REL_TOL):
            return None
        if not low < param.value < high:
            return f'Parameter {param.name} out of range Min: {low}, Max: {high}, value: {param.value}'
        if r.step != 0.0:
            steps = round((param.value - low) / r.step)
            if not math.isclose(low + steps * r.step, param.value, rel_tol=PARAM_REL_TOL):
                return (f'The parameter value for {param.name} is not close enough to a valid step. '
                        f'Min: {low}, max: {high}, value: {param.value}, step: {r.step}')
    return None
