"""A node's parameter services (~/list_parameters, ...), so `ros2 param` works as on real ROS 2."""
from rcl_interfaces.msg import ListParametersResult, ParameterDescriptor, SetParametersResult
from rcl_interfaces.srv import (
    DescribeParameters, GetParameters, GetParameterTypes, ListParameters, SetParameters, SetParametersAtomically,
)

from rclpy.exceptions import ParameterNotDeclaredException
from rclpy.parameter import Parameter
from rclpy.qos import qos_profile_parameters


class ParameterService:
    def __init__(self, node):
        self._node = node
        for srv_type, name, callback in (
            (DescribeParameters, 'describe_parameters', self._describe),
            (GetParameterTypes, 'get_parameter_types', self._types),
            (GetParameters, 'get_parameters', self._get),
            (ListParameters, 'list_parameters', self._list),
            (SetParameters, 'set_parameters', self._set),
            (SetParametersAtomically, 'set_parameters_atomically', self._set_atomically),
        ):
            node.create_service(srv_type, f'~/{name}', callback, qos_profile=qos_profile_parameters)

    def _describe(self, request, response):
        node = self._node
        response.descriptors = [node.describe_parameter(n) if node.has_parameter(n) else ParameterDescriptor(name=n)
                                for n in request.names]
        return response

    def _types(self, request, response):
        response.types = [self._value(n).type_.value for n in request.names]
        return response

    def _get(self, request, response):
        response.values = [self._value(n).get_parameter_value() for n in request.names]
        return response

    def _list(self, request, response):
        names = sorted(self._node._parameters)
        prefixes = list(request.prefixes)
        if prefixes:
            names = [n for n in names if any(n == p or n.startswith(p + '.') for p in prefixes)]
        response.result = ListParametersResult(names=names, prefixes=sorted({n.rsplit('.', 1)[0] for n in names if '.' in n}))
        return response

    def _set(self, request, response):
        results = []
        for msg in request.parameters:
            try:
                results.append(self._node.set_parameters([Parameter.from_parameter_msg(msg)])[0])
            except (ParameterNotDeclaredException, ValueError) as error:
                results.append(SetParametersResult(successful=False, reason=str(error)))
        response.results = results
        return response

    def _set_atomically(self, request, response):
        try:
            response.result = self._node.set_parameters_atomically(
                [Parameter.from_parameter_msg(m) for m in request.parameters])
        except (ParameterNotDeclaredException, ValueError) as error:
            response.result = SetParametersResult(successful=False, reason=str(error))
        return response

    def _value(self, name):
        """The parameter, or an unset one (the services answer for undeclared names too)."""
        return self._node._parameters.get(name) or Parameter(name, Parameter.Type.NOT_SET)
