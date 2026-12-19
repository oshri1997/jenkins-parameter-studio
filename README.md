<div dir="rtl" lang="he">

# Jenkins Parameter Studio

כלי מקומי לבנייה ולעריכה של טופסי הפרמטרים של Jenkins. גררו שדות לקנבס, הגדירו תנאים בין פרמטרים ובדקו את הטופס בתצוגה מקדימה לפני היצירה או העדכון של ג׳וב. סביבת העבודה, פרופילי החיבור והגיבויים נשמרים ב־SQLite.

## הפעלה מהירה עם Docker Hub

```sh
docker run -d --name jenkins-parameter-studio -p 127.0.0.1:8085:8085 -v jps-data:/data oshri1997/jenkins-parameter-studio:v1.0.1
```

פתחו את [Studio](http://localhost:8085) והגדירו שרת Jenkins ב־Connections. כדי להתחבר מהמכולה לשירות במחשב עם Docker Desktop השתמשו ב־`host.docker.internal`. להפעלה עם Jenkins Lab השתמשו ב־Compose לפי ההוראות בהמשך. השירות מיועד לשימוש מקומי של משתמש יחיד. אל תחשפו את הפורט לרשת. קובץ SQLite מכיל פרטי חיבור וגיבויי תצורה ויש להגביל אליו גישה.

## הפעלת Studio ו־Jenkins Lab ב־Windows

הפעילו את הפקודות מתוך תיקיית הפרויקט כשמנוע Docker Desktop פועל.

```powershell
& ./scripts/setup.ps1
docker compose up -d --build
docker compose ps
```

- [Jenkins Parameter Studio](http://localhost:8085)
- [Jenkins Lab](http://localhost:8080)
- [ג׳וב הדוגמה](http://localhost:8080/job/studio-lab/job/releases/job/parameter-demo/)

הסקריפט בוחר פורטים פנויים ושומר אותם ב־`.env` בהרצה הראשונה. בדקו את `STUDIO_PORT` ואת `JENKINS_PORT` בקובץ אם הכתובות שונות. התחברו ל־Jenkins עם המשתמש `studio` והסיסמה `LAB_PASSWORD` מתוך `.env`. פרופיל **Jenkins Lab** מוגדר אוטומטית. פרופילים נוספים שומרים API tokens ב־SQLite בצד השרת.

הבנייה הראשונה מורידה את תמונות הבסיס, חבילות היישום ותוספי Jenkins. לאחריה אפשר להפעיל את התמונות המקומיות עם `docker compose up -d --no-build --pull never`. נכסי הממשק, הגופנים, התוספים והתלויות מגיעים מהתמונות. שמירת Studio ושמירת Jenkins נמצאות ב־volumes נפרדים. אפשר להגדיר ב־`.env` את `JENKINS_IMAGE`, `NODE_IMAGE` ואת `PYTHON_IMAGE` ככתובות תמונות בסיס תואמות ב־registry פנימי. [תיעוד תמונת Jenkins הרשמית](https://github.com/jenkinsci/docker)

לעצירה עם שמירת הנתונים השתמשו ב־`docker compose stop`. אם פורט ששמור ב־`.env` נתפס לאחר ההתקנה, עדכנו את מספר הפורט בקובץ והפעילו שוב את Compose.

## עבודה בעורך

1. הוסיפו שדות מהספרייה והזיזו אותם בקנבס או בכפתורי החצים. אפשר לשייך שדות לקבוצות, לשכפל, למחוק ולראות את התלויות.
2. בחרו שדה ופתחו **Conditions**. כל כלל משלב השוואות ב־AND או OR. **Jenkins form** מציין כלל שמתורגם ל־Groovy ב־sandbox. **Simulation only** מציין פעולה הזמינה ב־Preview.
3. פתחו **Preview** כדי לשנות קלט, לבדוק את הערכים ולהריץ ולידציה. פרמטרי Git ו־Credentials ותסריטי Groovy מיובאים מקבלים את הערכים החיים שלהם בטופס Jenkins.
4. **Create job** יוצר ג׳וב במצב מושבת (Disabled). אפשר לבחור Freestyle או Pipeline ולהשתמש בג׳וב קיים כתבנית. ב־**Update job** סוקרים את השינויים ב־XML ומאשרים את העדכון. Studio שומר גיבוי לפני הכתיבה. תפריט הגיבויים באותו אשף מאפשר להחזיר `config.xml` שלם, וגם פעולת השחזור שומרת עותק של המצב הקודם.
5. **Import file** מקבל XML של ג׳וב, מקטע פרמטרים או JSON של Studio. **Connections** מאפשר לבדוק פרופיל ולייבא מתיקיות Jenkins. XML של פרמטרים מיובאים נשמר עבור ייצוא חוזר. סקריפט Groovy מיובא מוצג כקוד. את הכללים החזותיים שומרים בקובץ JSON של Studio.
6. **Export** כולל `config.xml`, מקטע פרמטרים, JSON, פקודות CLI ו־REST, ו־Job DSL עבור String, Multi-line String, Boolean ו־Choice. הפקודות מיועדות למעטפת תואמת POSIX ומשתמשות בקובצי אימות מקומיים. קובץ `jenkins-auth.txt` עבור CLI מכיל `username:token` וקובץ `jenkins.netrc` עבור curl מכיל `machine`, `login` ו־`password` (ה־API token).

בעדכון, Studio מחליף את מקטע הפרמטרים מתוך ה־XML הנוכחי ושומר את הגדרת ה־Pipeline. כשמזוהה הגדרת פרמטרים ב־Pipeline inline או הפניה ל־Jenkinsfile ב־SCM, האשף מתריע ש־Jenkinsfile עלול לדרוס את השינוי בהרצה הבאה. Git Parameter משתמש ב־SCM שהוגדר בג׳וב או בתבנית שלו. [תיעוד Git Parameter](https://plugins.jenkins.io/git-parameter/)

## עבודה בקנבס

- לחצו על הפח בקצה כרטיס הפרמטר למחיקה. לחצו על Undo deletion לפני העריכה הבאה כדי לשחזר אותו.
- גררו את סמל הקישור מפרמטר המקור לשדה התלוי. בדקו את התנאי ב־Preview לפני יצירת הג׳וב.
- תחת Git Parameter אפשר לבחור שמות קצרים, סינון ומיון. כשמציגים Branch ו־Tag יחד בשמות קצרים, זיהוי תג מבוסס על תבנית שם כמו `v1.2`. התאימו את התבנית לשמות במאגר לפני הגדרת התנאי. אם השמות חופפים, השתמשו בבחירה נפרדת לסוג ההפניה.
- הפעילו Enable search in Jenkins כדי להוסיף חיפוש בטופס הבנייה. חיפוש ב־Choice משתמש בתוסף Active Choices. בדקו את התאימות לשרת בשלב Review job.
- בחרו Dark, Light או System בסרגל העליון. הבחירה נשמרת בדפדפן.

[העורך במצב כהה](screenshots/10-dark-editor.png) · [חיפוש בטופס Jenkins](screenshots/11-jenkins-filters.png)

## הגדרות נוספות בספרייה

גררו סוג לקנבס וערכו אותו ב־Properties. [צילום העורך](screenshots/12-extra-editor.png) · [טופס הבנייה](screenshots/13-extra-jenkins.png)

- **Parameter Separator** מוסיף כותרת וקו בטופס Jenkins עצמו. גררו אותו לפני השדה הראשון במקטע.
- **Extensible Choice** מאפשר רשימה מקומית או שם של רשימה גלובלית שהוגדרה בשרת. אפשר לאפשר הקלדה חופשית. מקורות אחרים מיובאים כ־XML.
- **Multiselect Parameter** מציג בחירות תלויות. כל עמודה היא רמה עם כותרת ושם משתנה. כל שורה היא צירוף מותר. Add path מוסיף צירוף ו־Add level מוסיף רמה. עצים עם תוויות נפרדות לערכים או עומק משתנה נשמרים כ־XML.
- **List Git Branches** קורא מהכתובת של המאגר בלי לשנות את הגדרות ה־SCM. הזינו Remote URL ובמידת הצורך מזהה Credentials. ברירת המחדל מקצרת שמות ענפים.
- **Run Parameter** מובנה ב־Jenkins. הגדירו ב־Source job נתיב מלא כגון `studio-lab/releases/parameter-demo`. את רשימת הבניות בפועל טוען Jenkins.

## ייצוא רשימת תוספים

בחרו ב־Connections את פרופיל השרת הרצוי, לחצו על **Test connection** ואז על **Export all plugins**. הקובץ `jenkins-plugins.json` מכיל רק מזהי תוספים, גרסאות ודגלי active ו־enabled, גם כאשר החיפוש מסנן את התצוגה. נדרשת הרשאה לקרוא את רשימת התוספים בשרת.

## בחירת פרטי גישה לפי תיקייה

הוסיפו Credentials, List Git Branches או Git Parameter עם כתובת checkout. באשף בחרו שרת, מלאו את נתיב הג׳וב ולחצו **Load folder IDs**. בחרו מזהה מהתיקייה או מתיקיית אב. הבחירה באשף חלה על הפעולה הנוכחית. עדכון פרמטרים אינו משנה את ה־SCM. ניתן להקליד מזהה ידנית כשהרשאות Jenkins מונעות קריאת רשימות.

רשימת המזהים משקפת הרשאות צפייה של החיבור. Jenkins בודק את סוג הסוד, הדומיין והרשאות השימוש בפועל. פרמטר Credentials נותן למשתמש אפשרות לשנות בחירה בזמן הבנייה. בחירת מזהה לבדה אינה מבצעת קריאה ל־Artifactory.

## פרסום גרסה באמצעות תגית Git

GitHub Actions בונה ומריץ בדיקת הפעלה ל־Studio בעדכונים לענף `main` ובבקשות מיזוג. פרסום ל־Docker Hub מתבצע רק מתגית Git תקינה כשם תגית Docker. הגדירו ב־Actions את הסוד `DOCKERHUB_TOKEN` עם הרשאת כתיבה ליעד. לדוגמה, לפרסום גרסה חדשה מתוך גרסה שנבדקה הריצו את הפקודות הבאות.

```sh
git tag v1.0.2
git push origin v1.0.2
```

התוצאה היא `oshri1997/jenkins-parameter-studio:v1.0.2` עבור Linux AMD64. אין שינוי אוטומטי ל־latest. ה־Lab נשאר רכיב מקומי של Compose.

## הרצת הבדיקות המקומיות

נדרשים Chrome מקומי, Node.js ו־Python עם התלויות שב־`requirements.txt`.

```powershell
python -m pip install -r requirements.txt
Set-Location web
npm.cmd ci
npm.cmd run build
node lab-browser.mjs
Set-Location ..
python tests/lab_api.py
Set-Location web
node lab-browser.mjs --plugins
```

בדיקת הדפדפן יוצרת את ג׳וב הדוגמה דרך האשף כשהוא חסר. היא מאפשרת זמנית את הג׳וב לצורך הבדיקה, שולחת בניית TAG ומכבה אותו בסיום. בדיקת ה־API משתמשת בג׳ובים ייעודיים תחת `studio-lab/releases` ומייצאת fixtures ישירות מה־Jenkins הפעיל.

התוצאות, התנהגות השדות המוסתרים וקישורים לכל הצילומים מופיעים ב־[דוח הבדיקות](TEST-RESULTS.md).

</div>
