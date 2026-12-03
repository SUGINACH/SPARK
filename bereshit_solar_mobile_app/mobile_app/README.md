# בראשית סולאר - אפליקציית מובייל (Flutter)

גרסה ניידת ל-CRM, לאנשי מכירות בשטח. עובדת מול **אותו גיליון Google Sheets** בדיוק
כמו המערכת בדפדפן - שתי המערכות ממשיכות לפעול יחד, ותמיד דרך אותן פונקציות
ב-Code.gs (אין שכפול לוגיקה).

## שתי דרכי חיבור (T20)

1. **שרת פרטי (מומלץ):** במסך ההגדרות מזינים את **כתובת השרת** (למשל `https://spark.example.com`)
   ו**שם משתמש וסיסמה** (כמו בכניסה לאתר). האפליקציה נכנסת דרך `POST /api {action:'login'}`
   ושומרת אסימון; כל הקריאות הן `POST /api {action, args, token}` — אותו פרוטוקול בדיוק של
   Code.gs. ה-WebView פותח את דפי השלבים ישירות מהשרת, והכניסה מתבצעת באתר עצמו.
2. **Apps Script ישירות (כמו קודם):** כתובת ה-Web App‏ (`.../exec`) + מפתח API
   (`setApiKey_oneTime`), דרך ה-GET הישן `?api=customers&apiKey=...`.

## איך זה בנוי

- **מסך רשימת לקוחות + חיפוש** - נתונים ניידים, נטענים דרך ה-API החדש (`apiCustomerList`).
- **מסך פרטי לקוח** - מציג את השלב הבא (בדיוק כמו הכפתורים ב-Index.html).
- **WebView** - כשלוחצים "המשך לשלב X" / "פתח טופס" / "פתח הצעת מחיר", האפליקציה
  פותחת את אותו דף HTML קיים בדיוק (ConsumptionAnalysis.html / SystemSizing.html /
  FinancialModel.html / Form.html / PrintQuote.html) בתוך חלון מובנה - שום דבר
  מהלוגיקה המורכבת (מנוע האיחוד, זיהוי שבת הלכתי, מנוע ההמלצה, המודל הפיננסי)
  לא שוכפל ב-Dart.

## הכנה בצד השרת (חד-פעמי)

**דרך השרת הפרטי:** אין הכנה מיוחדת — ודאו שהשרת רץ ושקיים משתמש editor
(במצב local: `node server.js add-user ...`; במצב proxy: `addUser_oneTime`).

**דרך Apps Script ישירות:**

1. ב-Code.gs המעודכן קיימות הפונקציות `handleApiRequest`, `apiCustomerList`,
   `apiCustomerDetail`, `setApiKey_oneTime`. יש להעלות את הקובץ ל-Apps Script (אם עוד לא הועלה).
2. בעורך ה-Apps Script: לפתוח את `setApiKey_oneTime`, להחליף את
   `'CHANGE-ME-to-a-random-32-char-string'` במחרוזת אקראית משלכם (32+ תווים -
   אפשר ליצור באתר כמו passwordsgenerator.net), להריץ את הפונקציה פעם אחת.
3. לוודא שהפריסה (Deploy → Manage deployments) עדכנית לגרסת Code.gs הזו.
4. לשמור את כתובת ה-Web App (`.../exec`) ואת המפתח שבחרתם - יידרשו בהגדרות האפליקציה.

## הרצה מקומית (לבדיקה, לפני בניית APK/IPA)

```bash
cd mobile_app
flutter pub get
flutter run
```

בעליית האפליקציה בפעם הראשונה היא תבקש את כתובת השרת ואת פרטי הכניסה (או מפתח API
לחיבור Apps Script) - אלה נשמרים במכשיר (SharedPreferences; האסימון בלבד בזיכרון,
לא הסיסמה — היא נשמרת עדכנית רק ב-SharedPreferences מוצפן של המכשיר) ולא צריך להזין שוב.

## בניית APK להתקנה על אנדרואיד

```bash
flutter build apk --release
```
הקובץ ייווצר ב-`build/app/outputs/flutter-apk/app-release.apk` - להעביר למכשיר ולהתקין
(יידרש לאשר "התקנה ממקורות לא ידועים" בהגדרות האנדרואיד בפעם הראשונה).

## גרסת iOS

דורשת Mac עם Xcode (לא ניתן לבנות iOS על Windows/Linux). כשתהיה מוכנה לכך:
```bash
flutter build ios --release
```
ואז דרך Xcode להעלות ל-TestFlight/App Store. אותו קוד Dart בדיוק עובד גם שם -
אין צורך בשינוי לוגיקה, רק בהגדרת חשבון מפתחים של אפל.

## מבנה הקבצים

```
mobile_app/
  pubspec.yaml
  lib/
    main.dart                          # נקודת כניסה + בדיקת הגדרות ראשונית
    models/customer.dart               # מודל לקוח קליל (תואם ל-apiCustomerList)
    services/api_service.dart          # כל התקשורת: שרת פרטי (POST /api + התחברות) או Apps Script
    screens/settings_screen.dart       # הגדרות: כתובת שרת + משתמש/סיסמה (או מפתח API)
    screens/customer_list_screen.dart  # רשימה + חיפוש
    screens/customer_detail_screen.dart# פרטי לקוח + כפתורי "המשך"
    screens/webview_screen.dart        # עטיפת WebView לדפי ה-HTML הקיימים
```

## הערה חשובה - לא נבדק בפועל

בסביבת העבודה שבה נכתב קוד זה אין Flutter/Dart SDK מותקן - כל הקבצים נכתבו
בעיון לפי תחביר Dart/Flutter תקני ונבדקו ידנית (כולל בדיקת איזון סוגריים
אוטומטית), אבל **לא הורצו/קומפלו בפועל**. מומלץ להריץ `flutter pub get` ואז
`flutter analyze` כצעד ראשון אחרי ההורדה, לפני `flutter run` - כדי לתפוס כל
בעיה שנשארה, בדיוק כמו שהייתי בודק סינטקס JS עם node לאורך כל הפרויקט הזה.
