// What people reach for first when they need a password. Written by hand and short on purpose; a larger list can go into PHRASES.

/** Words that count for nothing in a password, wherever they stand. Small letters, no spaces. */
export const WORDS = [
  "tickln", "password", "passwort", "passcode", "passphrase", "pass", "welcome", "letmein", "admin", "administrator", "root", "user", "guest", "login",
  "signin", "changeme", "default", "secret", "test", "testing", "temp", "temporary", "master", "access", "account", "company", "office", "server", "computer",
  "internet", "google", "facebook", "samsung", "iphone", "windows", "microsoft", "qwerty", "azerty", "asdf", "zxcv", "abc", "iloveyou", "loveyou", "love",
  "forever", "hello", "whatever", "trustno", "sunshine", "princess", "dragon", "monkey", "shadow", "superman", "batman", "spiderman", "ironman", "starwars",
  "pokemon", "naruto", "minecraft", "harrypotter", "football", "baseball", "basketball", "soccer", "hockey", "liverpool", "arsenal", "chelsea", "barcelona",
  "realmadrid", "manchester", "united", "juventus", "butterfly", "chocolate", "flower", "freedom", "blessed", "jesus", "christ", "allah", "bismillah",
  "alhamdulillah", "habibi", "mohammed", "mohamed", "muhammad", "ahmed", "ahmad", "michael", "jennifer", "jessica", "charlie", "jordan", "daniel", "ashley",
  "summer", "winter", "spring", "autumn", "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "كلمةالسر", "كلمةالمرور", "كلمةسر", "كلمةمرور", "بسمالله", "الحمدلله", "محمد", "احمد", "أحمد", "مرحبا", "حبيبي",
];

/** Whole passwords that the rules for words and patterns don't catch. Small letters, no spaces. */
export const PHRASES = [
  "correcthorsebatterystaple", "thisismypassword", "thisisapassword", "thisisasecret", "ihatepasswords", "iforgotmypassword", "iforgotit", "idontknow", "donotenter",
  "nopasswordneeded", "opensesame", "openthedoor", "letmeinplease", "youshallnotpass", "maytheforcebewithyou", "winteriscoming", "tobeornottobe", "hakunamatata",
  "supercalifragilisticexpialidocious", "onceuponatime", "nevergiveup", "carpediem", "ilovemyfamily", "ilovemymom", "ilovemywife", "ilovemyhusband", "ilovemydog",
  "mynameis", "helloworld", "inshallah", "mashallah", "lailahaillallah", "neversaynever", "liveloveaughlove", "livelaughlove", "teamworkmakesthedreamwork",
];

/** Rows of a keyboard and other orders. A run of four or more from one of these counts for nothing, in both directions. */
export const RUNS = [
  "abcdefghijklmnopqrstuvwxyz", "01234567890123456789", "qwertyuiop", "asdfghjkl", "zxcvbnm", "azertyuiop", "qsdfghjklm", "wxcvbn", "qwertzuiop", "yxcvbnm",
  "qazwsxedcrfvtgbyhnujmikolp", "1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p", "1q2w3e4r5t6y7u8i9o0p", "q1w2e3r4t5y6u7i8o9p0", "!@#$%^&*()",
  "ضصثقفغعهخحجد", "شسيبلاتنمكط", "ابتثجحخدذرزسشصضطظعغفقكلمنهوي",
];
