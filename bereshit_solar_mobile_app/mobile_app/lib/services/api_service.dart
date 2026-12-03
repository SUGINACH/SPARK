import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../models/customer.dart';

/// שכבת התקשורת היחידה של האפליקציה. שתי דרכים להגדרה (T20):
///  1. שרת פרטי (server.js): כתובת השרת (למשל https://spark.example.com) + שם משתמש וסיסמה.
///     הכניסה עוברת ב-POST /api‏ {action:'login'} ומחזירה אסימון; כל הקריאות הבאות הן
///     POST /api‏ {action, args, token} - אותו פרוטוקול בדיוק של Apps Script/Code.gs.
///  2. Apps Script ישירות (כמו קודם): כתובת Web App‏ (/exec) + מפתח שירות (BS_API_KEY),
///     דרך ה-GET הישן ?api=customers&apiKey=...
/// חשוב: השרת מחזיר תמיד HTTP 200 (כמו Apps Script) - הבדיקה היחידה להצלחה היא
/// שדה ok בתוך גוף ה-JSON.
class ApiException implements Exception {
  final String message;
  ApiException(this.message);
  @override
  String toString() => message;
}

class ApiService {
  static const _prefsUrlKey = 'webAppUrl';
  static const _prefsKeyKey = 'apiKey';
  static const _prefsUserKey = 'username';
  static const _prefsPassKey = 'password';
  static const _prefsTokenKey = 'apiToken';

  String? _baseUrl;
  String? _apiKey;
  String? _username;
  String? _password;
  String? _token;

  Future<void> loadSettings() async {
    final prefs = await SharedPreferences.getInstance();
    _baseUrl = prefs.getString(_prefsUrlKey);
    _apiKey = prefs.getString(_prefsKeyKey);
    _username = prefs.getString(_prefsUserKey);
    _password = prefs.getString(_prefsPassKey);
    _token = prefs.getString(_prefsTokenKey);
  }

  /// מוגדר כשיש כתובת וגם (משתמש+סיסמה לשרת הפרטי) או (מפתח ל-Apps Script).
  Future<bool> get isConfigured async {
    await loadSettings();
    final hasLogin = (_username?.isNotEmpty ?? false) && (_password?.isNotEmpty ?? false);
    final hasKey = _apiKey?.isNotEmpty ?? false;
    return (_baseUrl?.isNotEmpty ?? false) && (hasLogin || hasKey);
  }

  Future<void> saveSettings({
    required String webAppUrl,
    String? apiKey,
    String? username,
    String? password,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefsUrlKey, webAppUrl.trim());
    await prefs.setString(_prefsKeyKey, (apiKey ?? '').trim());
    await prefs.setString(_prefsUserKey, (username ?? '').trim());
    await prefs.setString(_prefsPassKey, (password ?? '').trim());
    await prefs.remove(_prefsTokenKey);          // החלפת הגדרות מבטלת אסימון קודם
    _baseUrl = webAppUrl.trim();
    _apiKey = (apiKey ?? '').trim();
    _username = (username ?? '').trim();
    _password = (password ?? '').trim();
    _token = null;
  }

  Future<String?> get webAppUrl async {
    await loadSettings();
    return _baseUrl;
  }

  bool get _privateServerMode =>
      (_username?.isNotEmpty ?? false) && (_password?.isNotEmpty ?? false);

  Uri _apiUri() {
    final base = (_baseUrl ?? '').trim();
    if (base.isEmpty) throw ApiException('לא הוגדרה כתובת השרת. יש להגדיר במסך ההגדרות.');
    // שרת פרטי: נקודת הקצה היא /api (משלים אוטומטית אם הוזן שורש האתר); Apps Script: /exec כמו שהוזן.
    final isExec = base.contains('/exec');
    if (!isExec && _privateServerMode) {
      final root = base.endsWith('/') ? base.substring(0, base.length - 1) : base;
      return Uri.parse(root + '/api');
    }
    return Uri.parse(base);
  }

  // ---- מצב שרת פרטי: POST {action, args, token} ----
  Future<Map<String, dynamic>> _post(String action, [List<dynamic>? args]) async {
    await loadSettings();
    final uri = _apiUri();
    if (_token == null) await _login();
    Map<String, dynamic> body;
    try {
      final bodyJson = jsonEncode({
        'action': action,
        'args': args ?? const <dynamic>[],
        if (_token != null) 'token': _token,
      });
      final response = await http
          .post(uri, headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: bodyJson)
          .timeout(const Duration(seconds: 30));
      body = _parseJson(response.body);
    } catch (e) {
      if (e is ApiException) rethrow;
      throw ApiException('שגיאת רשת: לא ניתן להגיע לשרת. ודאו חיבור לאינטרנט ושכתובת השרת נכונה.\n($e)');
    }
    if (body['ok'] != true) {
      final code = body['code'] as String?;
      // אסימון שפג: כניסה מחדש וניסיון חוזר אחד
      if (code == 'session_expired' || code == 'unauthorized') {
        _token = null;
        await _login();
        return _post(action, args);
      }
      throw ApiException(body['error'] as String? ?? 'שגיאה לא ידועה מהשרת.');
    }
    return body;
  }

  Future<void> _login() async {
    if (!_privateServerMode) throw ApiException('לא הוגדרו שם משתמש וסיסמה (שרת פרטי) ולא מפתח API. יש להגדיר במסך ההגדרות.');
    final uri = _apiUri();
    final bodyJson = jsonEncode({'action': 'login', 'args': [_username, _password]});
    final response = await http
        .post(uri, headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: bodyJson)
        .timeout(const Duration(seconds: 20));
    final body = _parseJson(response.body);
    if (body['ok'] != true) {
      _token = null;
      throw ApiException(body['error'] as String? ?? 'הכניסה נכשלה.');
    }
    final result = (body['result'] ?? const {}) as Map<String, dynamic>;
    _token = result['token'] as String?;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefsTokenKey, _token ?? '');
    if (_token == null) throw ApiException('השרת לא החזיר אסימון כניסה.');
  }

  Map<String, dynamic> _parseJson(String text) {
    try {
      return jsonDecode(text) as Map<String, dynamic>;
    } catch (e) {
      throw ApiException('תשובת שרת לא תקינה (לא JSON). ייתכן שהכתובת שגויה.');
    }
  }

  // ---- מצב Apps Script ישירות: ה-GET הישן ?api=...&apiKey=... ----
  Uri _buildUri(String api, [Map<String, String>? extra]) {
    if (_baseUrl == null || _apiKey == null || _apiKey!.isEmpty) {
      throw ApiException('לא הוגדרו כתובת השרת ומפתח ה-API. יש להגדיר במסך ההגדרות.');
    }
    final params = <String, String>{'api': api, 'apiKey': _apiKey!};
    if (extra != null) params.addAll(extra);
    return Uri.parse(_baseUrl!).replace(queryParameters: params);
  }

  Future<Map<String, dynamic>> _get(String api, [Map<String, String>? extra]) async {
    await loadSettings();
    final uri = _buildUri(api, extra);
    late http.Response response;
    try {
      response = await http.get(uri).timeout(const Duration(seconds: 20));
    } catch (e) {
      throw ApiException('שגיאת רשת: לא ניתן להגיע לשרת. ודאו חיבור לאינטרנט ושכתובת ה-Web App נכונה.\n($e)');
    }
    final body = _parseJson(response.body);
    if (body['ok'] != true) {
      throw ApiException(body['error'] as String? ?? 'שגיאה לא ידועה מהשרת.');
    }
    return body;
  }

  // ---- API הציבורי (משותף לשני המצבים) ----
  Future<List<Customer>> fetchCustomers() async {
    await loadSettings();
    if (_privateServerMode) {
      final body = await _post('getInitialData');
      final customers = ((body['result'] ?? const {}) as Map<String, dynamic>)['customers'] as List<dynamic>? ?? [];
      return customers.map((e) {
        final m = e as Map<String, dynamic>;
        final get = (String k) => (m[k] ?? '').toString();
        return Customer(
          clientId: get('ID (מזהה)'),
          name: get('שם הלקוח'),
          address: get('כתובת'),
          phone: get('טלפון'),
          projectTitle: get('כותרת הפרויקט'),
        );
      }).toList();
    }
    final body = await _get('customers');
    final list = (body['customers'] as List<dynamic>? ?? []);
    return list.map((e) => Customer.fromJson(e as Map<String, dynamic>)).toList();
  }

  /// פרטי לקוח מלאים - מפתחות עבריים גולמיים (כמו שהם בגיליון), בדיוק כמו
  /// mapServerCustomerToQuoteData ב-PrintQuote.html. לא ממופה למודל Dart נפרד
  /// כי המסך היחיד שצריך את זה (CustomerDetailScreen) רק מציג שדות בודדים.
  Future<Map<String, dynamic>> fetchCustomerDetail(String clientId) async {
    await loadSettings();
    if (_privateServerMode) {
      final body = await _post('getCustomerData', [clientId]);
      return (body['result'] ?? const {}) as Map<String, dynamic>;
    }
    final body = await _get('customer', {'id': clientId});
    return body['customer'] as Map<String, dynamic>;
  }
}
