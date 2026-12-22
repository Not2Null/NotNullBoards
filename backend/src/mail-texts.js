/** The messages the app sends, in both languages. No names: whoever registers chooses the name, and could write anything to a stranger with it. */
const TEXTS = {
  en: {
    reset: {
      subject: "Choose a new Tickln password",
      lines: ["Somebody asked for a new password for your Tickln account.", "The link works once, for 30 minutes."],
      button: "Choose a new password",
      end: "Wasn't it you? Then do nothing. Your password stays as it is.",
    },
    verify: {
      subject: "Confirm your address for Tickln",
      lines: ["Confirm that this address belongs to you.", "The link works for 24 hours."],
      button: "Confirm address",
      end: "You don't have a Tickln account? Then ignore this message.",
    },
    passwordChanged: {
      subject: "Your Tickln password was changed",
      lines: ["The password of your Tickln account was just changed. Every other device was signed out."],
      button: "Open Tickln",
      end: "Wasn't it you? Choose “Forgot your password?” on the sign-in page now to take your account back.",
    },
    accountDeleted: {
      subject: "Your Tickln account was deleted",
      lines: ["Your Tickln account, your name and this address were deleted.", "What you wrote in teams that go on stays there, without your name."],
      end: "This is the last message you get from us.",
    },
    copyLink: "If the button doesn't work, open this address:",
  },
  ar: {
    reset: {
      subject: "اختر كلمة مرور جديدة لـ Tickln",
      lines: ["طلب أحدهم كلمة مرور جديدة لحسابك في Tickln.", "يعمل الرابط مرة واحدة خلال 30 دقيقة."],
      button: "اختيار كلمة مرور جديدة",
      end: "لم تطلب ذلك؟ لا حاجة إلى أي إجراء، وتبقى كلمة مرورك كما هي.",
    },
    verify: {
      subject: "أكّد عنوانك لـ Tickln",
      lines: ["أكّد أن هذا العنوان لك.", "يعمل الرابط خلال 24 ساعة."],
      button: "تأكيد العنوان",
      end: "ليس لديك حساب في Tickln؟ تجاهل هذه الرسالة.",
    },
    passwordChanged: {
      subject: "غُيّرت كلمة مرورك في Tickln",
      lines: ["غُيّرت كلمة مرور حسابك في Tickln قبل قليل، وسُجّل الخروج من كل الأجهزة الأخرى."],
      button: "فتح Tickln",
      end: "لم تكن أنت؟ اختر الآن «نسيت كلمة المرور؟» في صفحة تسجيل الدخول لاستعادة حسابك.",
    },
    accountDeleted: {
      subject: "حُذف حسابك في Tickln",
      lines: ["حُذف حسابك في Tickln واسمك وهذا العنوان.", "ما كتبته في فرق ما زالت قائمة يبقى فيها دون اسمك."],
      end: "هذه آخر رسالة تصلك منا.",
    },
    copyLink: "إذا لم يعمل الزر، فافتح هذا العنوان:",
  },
};
export const KINDS = Object.keys(TEXTS.en).filter((k) => k !== "copyLink");
export const LOCALES = Object.keys(TEXTS);

/** The language of a request: the choice saved in the browser, else what the browser asks for, else English. The web app decides the same way. */
export function localeOf(req) {
  const saved = /(?:^|;\s*)tickln-lang=(\w+)/.exec(req.headers.cookie ?? "")?.[1];
  return LOCALES.includes(saved) ? saved : req.acceptsLanguages(...LOCALES) || "en";
}

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** { subject, text, html } of one message. Colours are the app's; the layout is plain, because mail programs understand little. */
export function writeMail(kind, locale, link = null) {
  const words = TEXTS[locale] ?? TEXTS.en;
  const { subject, lines, button, end } = words[kind];
  const paragraph = (text, style = "") => `<p style="margin:0 0 16px;${style}">${escape(text)}</p>`;
  const html = `<!doctype html>
<html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f4f0e6;color:#1e1a14;font:16px/26px 'Segoe UI',Tahoma,Arial,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:24px;background:#fbf9f3;border:1px solid #d8d0be;border-radius:6px">
<h1 style="margin:0 0 16px;font:600 22px/32px Georgia,Tahoma,serif">${escape(subject)}</h1>
${lines.map((line) => paragraph(line)).join("\n")}
${link ? `<p style="margin:0 0 16px"><a href="${escape(link)}" style="display:inline-block;padding:10px 16px;border-radius:3px;background:#b0401a;color:#ffffff;text-decoration:none">${escape(button)}</a></p>
${paragraph(words.copyLink, "font-size:13px;line-height:20px;color:#5a5345")}
<p dir="ltr" style="margin:0 0 16px;font-size:13px;line-height:20px;word-break:break-all">${escape(link)}</p>
` : ""}${paragraph(end, "margin:0;color:#5a5345")}
</div></body></html>
`;
  return { subject, html, text: `${[...lines, ...(link ? [`${button}:\n${link}`] : []), end].join("\n\n")}\n` };
}
