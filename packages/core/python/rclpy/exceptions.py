"""rclpy.exceptions."""


class NotInitializedException(Exception):
    def __init__(self, cause=None):
        super().__init__('rclpy.init() has not been called' + (f': {cause}' if cause else ''))


class ROSInterruptException(Exception):
    def __init__(self):
        super().__init__('rclpy.shutdown() has been called')


class ParameterException(Exception):
    def __init__(self, error_msg, parameters, *args):
        super().__init__(f'{error_msg}: {parameters}', *args)


class ParameterNotDeclaredException(ParameterException):
    def __init__(self, parameters, *args):
        super().__init__('Invalid access to undeclared parameter(s)', parameters, *args)


class ParameterAlreadyDeclaredException(ParameterException):
    def __init__(self, parameters, *args):
        super().__init__('Parameter(s) already declared', parameters, *args)


class InvalidParameterException(ParameterException):
    def __init__(self, parameter, *args):
        super().__init__('Invalid parameter name', parameter, *args)


class InvalidParameterValueException(ParameterException):
    def __init__(self, parameter, value, reason, *args):
        super().__init__(f'Invalid parameter value ({value}) for parameter. Reason: {reason}', parameter, *args)


class ParameterImmutableException(ParameterException):
    def __init__(self, parameter, *args):
        super().__init__('Attempted to modify read-only parameter', parameter, *args)


class ParameterUninitializedException(ParameterException):
    def __init__(self, parameter, *args):
        super().__init__('The parameter is not initialized', parameter, *args)
