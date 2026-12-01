import 'package:flutter_local_notifications/flutter_local_notifications.dart';

/// 本地通知：审批、提问、跑完时把用户叫回来；应用在前台时不打扰。
class NotificationService {
  static final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();
  static bool _ready = false;

  static Future<void> init() async {
    if (_ready) return;
    await _plugin.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      ),
    );
    final android = _plugin.resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin>();
    await android?.createNotificationChannel(
      const AndroidNotificationChannel(
        'dela',
        'Dela 提醒',
        description: '需要确认、有待回答的问题、任务完成',
        importance: Importance.high,
      ),
    );
    await android?.requestNotificationsPermission();
    _ready = true;
  }

  static Future<void> show({required String title, required String body}) async {
    if (!_ready) return;
    await _plugin.show(
      id: DateTime.now().millisecondsSinceEpoch ~/ 1000,
      title: title,
      body: body,
      notificationDetails: const NotificationDetails(
        android: AndroidNotificationDetails(
          'dela',
          'Dela 提醒',
          importance: Importance.high,
          priority: Priority.high,
          styleInformation: BigTextStyleInformation(''),
        ),
      ),
    );
  }
}
