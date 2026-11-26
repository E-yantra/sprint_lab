import { afterAll, beforeAll, expect, it } from 'vitest';
import { PyHarness } from './harness';

let py: PyHarness;
beforeAll(async () => {
  py = new PyHarness();
  await py.start();
}, 60_000);
afterAll(() => py.dispose());

it('imports message classes as on real ROS 2, with rosidl\'s repr', async () => {
  expect(await py.exec([
    'from std_msgs.msg import String',
    'from geometry_msgs.msg import Point',
    'print(String(data="hi"))',
    'print(repr(Point(x=1.5)))',
    'print(String._type)',
  ].join('\n'))).toEqual([
    "std_msgs.msg.String(data='hi')",
    'geometry_msgs.msg.Point(x=1.5, y=0.0, z=0.0)',
    'std_msgs/msg/String',
  ]);
});

it('fills defaults from the definitions: nested, arrays, fixed arrays, declared defaults', async () => {
  expect(await py.exec([
    'from geometry_msgs.msg import PoseStamped, Quaternion',
    'from sensor_msgs.msg import Imu',
    'from trajectory_msgs.msg import JointTrajectory',
    'p = PoseStamped()',
    'print(repr(p.header.frame_id), p.header.stamp.sec, p.pose.position.x)',
    'print(JointTrajectory().points, len(Imu().orientation_covariance), Imu().orientation_covariance[0])',
    'print(Quaternion().w)',
  ].join('\n'))).toEqual(["'' 0 0.0", '[] 9 0.0', '1.0']);
});

it('has the definitions\' constants', async () => {
  expect(await py.exec([
    'from action_msgs.msg import GoalStatus',
    'from action_msgs.srv import CancelGoal',
    'print(GoalStatus.STATUS_SUCCEEDED, GoalStatus().status, CancelGoal.Response.ERROR_GOAL_TERMINATED)',
  ].join('\n'))).toEqual(['4 0 3']);
});

it('names the type, the field and the valid fields for an unknown field', async () => {
  expect(await py.exec([
    'from std_msgs.msg import String',
    'try:',
    '    String(text="x")',
    'except TypeError as e:',
    '    print(e)',
    'try:',
    '    String().text = "x"',
    'except AttributeError as e:',
    '    print(e)',
  ].join('\n'))).toEqual([
    "std_msgs/msg/String has no field 'text' (fields: data)",
    "std_msgs/msg/String has no field 'text' (fields: data)",
  ]);
});

it('rejects whole numbers in float fields as rosidl does, with a hint', async () => {
  const out = await py.exec([
    'from geometry_msgs.msg import Point',
    'from trajectory_msgs.msg import JointTrajectoryPoint',
    'import numpy as np',
    'for make in (lambda: Point(x=1), lambda: JointTrajectoryPoint(positions=[0, 1]), lambda: JointTrajectoryPoint(positions=np.zeros(2))):',
    '    try:',
    '        make()',
    '        print("accepted")',
    '    except AssertionError as e:',
    '        print(e)',
    'print(JointTrajectoryPoint(positions=(0.0, 1.0)).positions)',
  ].join('\n'));
  expect(out[0]).toMatch(/^The 'x' field must be of type 'float' \(write 1\.0, not 1/);
  expect(out[1]).toBe("The 'positions' field must be a set or sequence and each value of type 'float' "
    + '(write 0.0, not 0: ROS 2 does not turn whole numbers into floats)');
  expect(out[2]).toMatch(/use \.tolist\(\) for a numpy array/);
  expect(out[3]).toBe("array('d', [0.0, 1.0])"); // rosidl stores float64[] as array.array
}, 60_000);

it('stores number arrays as rosidl does: sequences as array.array, fixed arrays as numpy', async () => {
  const out = await py.exec([
    'import array, json, numpy',
    'from sensor_msgs.msg import Imu, JointState',
    'from simlab import msgs',
    'js = JointState(position=[0.5, 1.0])',
    'print(type(js.position).__name__, js.position.typecode, list(js.position), type(JointState().velocity).__name__)',
    "same = array.array('d', [1.0])",
    'js.effort = same',
    'print(js.effort is same)',
    'for bad in (lambda: setattr(js, "effort", array.array("f", [1.0])), lambda: setattr(Imu(), "orientation_covariance", numpy.zeros(9, dtype=numpy.float32))):',
    '    try:',
    '        bad()',
    '    except AssertionError as e:',
    '        print(e)',
    'imu = Imu()',
    'cov = imu.orientation_covariance',
    'print(type(cov).__name__, cov.dtype, cov.shape)',
    'imu.orientation_covariance = [0.0] * 9',
    'print(type(imu.orientation_covariance).__name__, Imu() == Imu(), Imu(orientation_covariance=[1.0] * 9) == Imu())',
    'print(JointState(position=[1.0, 2.0]).position.__class__.__name__, "position=[1.0, 2.0]" in repr(JointState(position=[1.0, 2.0])))',
    "back = msgs.from_dict(JointState, {'position': [1, 2], 'velocity': [], 'effort': [], 'name': []})",
    "print(back.position, json.dumps(msgs.to_dict(imu)['orientation_covariance'])[:15])",
  ].join('\n'));
  expect(out).toEqual([
    'array d [0.5, 1.0] array',
    'True',
    "The 'effort' array.array() must have the type code of 'd'",
    "The 'orientation_covariance' numpy.ndarray() must have the dtype of 'numpy.float64'",
    'ndarray float64 (9,)',
    'ndarray True False',
    'array True',
    "array('d', [1.0, 2.0]) [0.0, 0.0, 0.0,",
  ]);
}, 60_000);

it('checks integer ranges, strings, bools and nested types', async () => {
  const out = await py.exec([
    'from std_msgs.msg import Int8, Bool, String, Header',
    'from geometry_msgs.msg import PoseStamped',
    'for make in (lambda: Int8(data=300), lambda: Bool(data=1), lambda: String(data=5), lambda: PoseStamped(header=String())):',
    '    try:',
    '        make()',
    '    except AssertionError as e:',
    '        print(e)',
    'print(Int8(data=-128).data, PoseStamped(header=Header(frame_id="world")).header.frame_id)',
  ].join('\n'));
  expect(out).toEqual([
    "The 'data' field must be an integer in [-128, 127]",
    "The 'data' field must be of type 'bool'",
    "The 'data' field must be of type 'str'",
    "The 'header' field must be of type 'std_msgs.msg.Header'",
    '-128 world',
  ]);
});

it('builds service and action classes with their parts', async () => {
  expect(await py.exec([
    'from std_srvs.srv import Trigger',
    'from control_msgs.action import FollowJointTrajectory',
    'print(Trigger._type, repr(Trigger.Response(success=True)))',
    'print(FollowJointTrajectory._type, FollowJointTrajectory.Goal().trajectory.joint_names)',
    'req = FollowJointTrajectory.Impl.SendGoalService.Request()',
    'print(list(req.get_fields_and_field_types()), FollowJointTrajectory.Impl.FeedbackMessage._type)',
    'print(FollowJointTrajectory.Impl.CancelGoalService._type, FollowJointTrajectory.Impl.GoalStatusMessage._type)',
  ].join('\n'))).toEqual([
    "std_srvs/srv/Trigger std_srvs.srv.Trigger_Response(success=True, message='')",
    'control_msgs/action/FollowJointTrajectory []',
    "['goal_id', 'goal'] control_msgs/action/FollowJointTrajectory_FeedbackMessage",
    'action_msgs/srv/CancelGoal action_msgs/msg/GoalStatusArray',
  ]);
});

it('describes fields the way rosidl does', async () => {
  expect(await py.exec([
    'from sensor_msgs.msg import JointState, Imu',
    'print(JointState.get_fields_and_field_types())',
    'print(Imu.get_fields_and_field_types()["orientation_covariance"])',
  ].join('\n'))).toEqual([
    "{'header': 'std_msgs/Header', 'name': 'sequence<string>', 'position': 'sequence<double>', 'velocity': 'sequence<double>', 'effort': 'sequence<double>'}",
    'double[9]',
  ]);
});

it('converts to and from the page\'s JSON, turning JSON whole numbers back into floats', async () => {
  expect(await py.exec([
    'from simlab import msgs',
    'from sensor_msgs.msg import JointState',
    'from geometry_msgs.msg import Point',
    'js = JointState(name=["a"], position=[0.5])',
    'js.header.frame_id = "base"',
    'd = msgs.to_dict(js)',
    'print(d["header"]["frame_id"], d["name"], d["position"])',
    'p = msgs.from_dict(Point, {"x": 1, "y": 0, "z": 2})',
    'print(repr(p.x), repr(p.z), msgs.from_dict(JointState, d) == js)',
  ].join('\n'))).toEqual(["base ['a'] [0.5]", '1.0 2.0 True']);
});

it('a missing type fails the import', async () => {
  expect(await py.exec([
    'try:',
    '    from std_msgs.msg import Nope',
    'except ImportError as e:',
    '    print("ImportError")',
    'try:',
    '    import nonexistent_msgs.msg',
    'except ImportError:',
    '    print("ImportError")',
  ].join('\n'))).toEqual(['ImportError', 'ImportError']);
});

it('has what the theme starters import: nav_msgs', async () => {
  expect(await py.exec([
    'from nav_msgs.msg import Odometry, Path',
    'print(Odometry._type, Path()._type, Odometry().pose.pose.orientation.w)',
  ].join('\n'))).toEqual([
    'nav_msgs/msg/Odometry nav_msgs/msg/Path 1.0',
  ]);
});
