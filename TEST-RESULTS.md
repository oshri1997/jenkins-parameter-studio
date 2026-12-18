# תוצאות הבדיקה המקומית

בעדכון מ־19 בדצמבר 2026 אומתו 67 תוספים פעילים. בדיקת `web/check-extra.mjs` עברה מול חמשת הפקדים הנוספים בטופס הבנייה. בדיקת `web/check-credentials.mjs` אימתה ירושה, הפרדת תיקיות, איפוס בחירה והעברת מזהה בלבד. הבדיקה יוצרת ומסירה מזהי בדיקה זמניים ב־Lab. הורצו בהצלחה גם בדיקות הקישורים, החיפוש ו־`tests/lab_api.py`.

נבדק ב־18 בדצמבר 2026 עם Docker Compose v2.35.1 ו־Jenkins LTS 2.580.3 על JDK 21. שני הקונטיינרים פועלים ב־[Studio](http://localhost:8085) וב־[Jenkins Lab](http://localhost:8080).

| בדיקה | תוצאה בפועל |
| --- | --- |
| בנייה והפעלה | נבנו שתי תמונות. `docker compose up -d --no-build --pull never` השתמש בתמונות המקומיות. |
| תוספים | 63 תוספים היו פעילים ומופעלים, כולל תשעת התוספים המבוקשים ו־Script Security. |
| עורך ו־Preview | נבדקו סידור בגרירה, שכפול, מחיקה, שיוך לקבוצה, תצוגת תלויות, תנאי TAG, בדיקת payload ואיפוס. |
| יצירה | האשף יצר Pipeline במצב Disabled בתיקייה `studio-lab/releases`. נוצר גם Freestyle במצב Disabled מתבנית עם Git SCM מקומי. |
| טופס Jenkins | נבדקו DEV, BRANCH ו־TAG בטופס. בנייה מס׳ 2 ב־`parameter-demo` הסתיימה ב־`SUCCESS` לאחר שליחת `GIT_TAG=v1.2`. ג׳וב הדוגמה הוחזר ל־Disabled. |
| Reactive ו־fallback | בחירת `MODE=TAG` החליפה את אפשרויות `ARTIFACT` ל־`tag-a`, `tag-b`. סקריפט שמעלה חריגה הציג את `safe-value` מתוך ה־fallback. |
| Git Parameter | `REPO_TAG` הציג את `v1.2` מ־`git://127.0.0.1/demo.git`, מאגר מקומי בתוך קונטיינר ה־Lab. |
| ייבוא, עדכון ושחזור | עברו ייבוא מהג׳וב ומ־XML ו־JSON, diff, דרישת אישור, דחיית גרסה ישנה, גיבוי ושחזור. ה־XML לאחר שחזור היה זהה בתים־מול־בתים, וקוד ה־Pipeline נשמר בעדכון. |
| ולידציה | זוהו שמות כפולים, מעגל תלות ופרמטרים המוגדרים ב־Jenkinsfile. |

## שדות מוסתרים ב־Jenkins

בדוגמה, בחירת TAG מסתירה את תיבות הקלט של `DEV_SERVER` ו־`GIT_BRANCH`. Jenkins עדיין הציג את התוויות ואת התיאורים שלהם, ושמר את שניהם בבנייה כמחרוזות ריקות. ה־Preview מציג רק את הקלטים הפעילים, מציין את השדות המוסתרים ומציג הערה על הערכים הריקים שנשלחו ב־Lab. ה־Groovy שנוצר רץ ב־sandbox עם fallback. ה־Lab השתמש בהרשאות Script Security הרגילות ללא אישור נוסף לתסריטים שנוצרו. [תיעוד Active Choices](https://plugins.jenkins.io/uno-choice/)

## ראיות מה־Lab

- [Jenkins config.xml של ג׳וב הדוגמה](tests/fixtures/jenkins-parameter-demo.xml)
- [Jenkins config.xml של ג׳וב בדיקת התוספים](tests/fixtures/jenkins-plugin-test.xml)
- [ערכים שנשמרו בבנייה](tests/fixtures/jenkins-build-observation.json)
- [רשימת תוספים וגרסאות מה־API של Jenkins](tests/fixtures/jenkins-installed-plugins.json)

## צילומי מסך

1. [העורך](screenshots/01-editor.png)
2. [בונה התנאים](screenshots/02-conditions.png)
3. [Preview](screenshots/03-preview.png)
4. [אשף היצירה](screenshots/04-create-job.png)
5. [טופס Jenkins עם TAG ו־`v1.2`](screenshots/05-jenkins-build-parameters.png)
6. [Reactive, fallback ו־Git Parameter ב־Jenkins](screenshots/06-jenkins-reactive-git.png)
