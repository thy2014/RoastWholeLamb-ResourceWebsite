/* 注册邮箱验证码、找回密码（不依赖构建的轻量前端增强；后端仍会再次校验临时邮箱与验证码） */
(function () {
  "use strict";

  var CFG = window.SITE_CONFIG || {};
  var API_BASE = String(CFG.apiBase || "").replace(/\/+$/, "");
  var $ = function (id) { return document.getElementById(id); };
  var LANG_INDEX = { en: 0, de: 1, fr: 2, es: 3, ja: 4 };

  function lang() {
    return (window.LambI18n && window.LambI18n.getLanguage && window.LambI18n.getLanguage()) || "zh-CN";
  }

  function translateZh(zh) {
    var l = lang();
    if (l === "zh-CN") return zh;
    var dict = window.__LAMB_I18N_DATA || {};
    var arr = dict[zh];
    if (!arr) return zh;
    return arr[LANG_INDEX[l]] || arr[0];
  }

  function cooldownText(sec) {
    var l = lang();
    if (l === "en") return "Resend in " + sec + "s";
    if (l === "de") return "Erneut in " + sec + "s";
    if (l === "fr") return "Renvoyer dans " + sec + "s";
    if (l === "es") return "Reenviar en " + sec + "s";
    if (l === "ja") return sec + "秒後に再送";
    return sec + " 秒后重发";
  }

  // 合并多语言词典（i18n.js 的 DICT 引用同一对象，这里追加后动态注入的节点也能被翻译）
  (function mergeDict() {
    var dict = (window.__LAMB_I18N_DATA = window.__LAMB_I18N_DATA || {});
    function add(zh, en, de, fr, es, ja) {
      if (!dict[zh]) dict[zh] = [en, de, fr, es, ja];
    }
    add(
      "填写邮箱并验证验证码，验证后完成注册",
      "Enter your email and verification code to finish signing up",
      "E-Mail und Bestätigungscode eingeben, um die Registrierung abzuschließen",
      "Saisissez votre e-mail et le code de vérification pour terminer l'inscription",
      "Introduce tu correo y el código de verificación para completar el registro",
      "メールアドレスと認証コードを入力して登録を完了",
    );
    add("邮箱", "Email", "E-Mail", "E-mail", "Correo electrónico", "メールアドレス");
    add("邮箱验证码", "Email code", "E-Mail-Code", "Code e-mail", "Código de correo", "メール認証コード");
    add("发送验证码", "Send code", "Code senden", "Envoyer le code", "Enviar código", "認証コードを送信");
    add("发送中…", "Sending…", "Senden…", "Envoi…", "Enviando…", "送信中…");
    add("请输入邮箱", "Enter your email", "E-Mail eingeben", "Saisissez votre e-mail", "Introduce tu correo", "メールアドレスを入力");
    add("6 位数字", "6 digits", "6 Ziffern", "6 chiffres", "6 dígitos", "6桁の数字");
    add("忘记密码？", "Forgot password?", "Passwort vergessen?", "Mot de passe oublié ?", "¿Olvidaste tu contraseña?", "パスワードをお忘れですか？");
    add("通过注册邮箱验证码重置密码", "Reset your password using a code sent to your registered email",
      "Passwort mit einem Code an deine registrierte E-Mail zurücksetzen",
      "Réinitialisez votre mot de passe avec un code envoyé à votre e-mail",
      "Restablece tu contraseña con un código enviado a tu correo registrado",
      "登録メールアドレスに届く認証コードでパスワードを再設定");
    add("找回密码", "Reset password", "Passwort zurücksetzen", "Réinitialiser le mot de passe", "Restablecer contraseña", "パスワード再設定");
    add("新密码", "New password", "Neues Passwort", "Nouveau mot de passe", "Nueva contraseña", "新しいパスワード");
    add("至少 4 位", "At least 4 characters", "Mindestens 4 Zeichen", "Au moins 4 caractères", "Al menos 4 caracteres", "4文字以上");
    add("重置密码", "Reset password", "Passwort zurücksetzen", "Réinitialiser", "Restablecer", "再設定");
    add("返回登录", "Back to sign in", "Zurück zur Anmeldung", "Retour à la connexion", "Volver a iniciar sesión", "ログインに戻る");
    add("请输入 6 位邮箱验证码", "Enter the 6-digit email code", "6-stelligen E-Mail-Code eingeben", "Saisissez le code e-mail à 6 chiffres", "Introduce el código de 6 dígitos", "6桁の認証コードを入力");
    add("验证码已发送，请查收邮箱（10 分钟内有效）", "Code sent. Check your inbox (valid for 10 minutes).",
      "Code gesendet. Prüfe dein Postfach (10 Minuten gültig).",
      "Code envoyé. Vérifiez votre boîte de réception (valable 10 minutes).",
      "Código enviado. Revisa tu correo (válido 10 minutos).",
      "認証コードを送信しました。メールをご確認ください（10分間有効）。");
    add("密码已重置，请重新登录", "Password reset. Please sign in again.", "Passwort zurückgesetzt. Bitte erneut anmelden.", "Mot de passe réinitialisé. Veuillez vous reconnecter.", "Contraseña restablecida. Inicia sesión de nuevo.", "パスワードを再設定しました。再度ログインしてください。");
    add("临时邮箱或不常用的一次性邮箱暂不支持发送验证码，请换用常用邮箱",
      "Disposable or uncommon temporary email addresses are not supported. Please use a regular email.",
      "Wegwerf- oder unübliche temporäre E-Mail-Adressen werden nicht unterstützt. Bitte nutze eine normale E-Mail.",
      "Les adresses e-mail jetables ou temporaires ne sont pas prises en charge. Utilisez une adresse habituelle.",
      "No se admiten correos temporales o desechables. Usa un correo habitual.",
      "一時メールや使い捨てメールには送信できません。通常のメールアドレスをご利用ください。");
    add("邮箱格式不正确", "Invalid email address", "Ungültige E-Mail-Adresse", "Adresse e-mail invalide", "Correo electrónico no válido", "メールアドレスの形式が正しくありません");
    add("发送太频繁，请稍后再试", "Too many requests. Please try again later.", "Zu viele Anfragen. Bitte später erneut versuchen.", "Trop de demandes. Réessayez plus tard.", "Demasiadas solicitudes. Inténtalo más tarde.", "送信回数が多すぎます。しばらくしてからお試しください。");
    add("验证码发送失败，请稍后再试或换用常用邮箱", "Failed to send the code. Try again later or use a regular email.",
      "Code konnte nicht gesendet werden. Später erneut versuchen oder eine normale E-Mail nutzen.",
      "Échec de l'envoi du code. Réessayez plus tard ou utilisez une adresse habituelle.",
      "No se pudo enviar el código. Inténtalo más tarde o usa un correo habitual.",
      "認証コードを送信できませんでした。後でもう一度お試しいただくか、通常のメールをご利用ください。");
    add("验证码不正确", "Incorrect verification code", "Falscher Bestätigungscode", "Code de vérification incorrect", "Código de verificación incorrecto", "認証コードが正しくありません");
    add("验证码不存在或已过期，请重新发送", "The code is missing or expired. Please resend it.", "Code fehlt oder ist abgelaufen. Bitte erneut senden.", "Le code est absent ou expiré. Veuillez le renvoyer.", "El código no existe o ha caducado. Vuelve a enviarlo.", "認証コードが存在しないか期限切れです。再送してください。");
    add("验证码错误次数过多，请重新发送", "Too many incorrect codes. Please resend.", "Zu viele falsche Codes. Bitte erneut senden.", "Trop de codes incorrects. Veuillez renvoyer.", "Demasiados códigos incorrectos. Vuelve a enviarlo.", "認証コードの誤りが多すぎます。再送してください。");
    add("用户名或邮箱不匹配", "Username and email do not match", "Benutzername und E-Mail passen nicht zusammen", "Le nom d'utilisateur et l'e-mail ne correspondent pas", "El usuario y el correo no coinciden", "ユーザー名またはメールアドレスが一致しません");
    add("请输入用户名", "Enter your username", "Benutzername eingeben", "Saisissez votre nom d'utilisateur", "Introduce tu usuario", "ユーザー名を入力");
    add("用户名至少 2 个字符", "Username must be at least 2 characters", "Benutzername muss mindestens 2 Zeichen haben", "Le nom d'utilisateur doit contenir au moins 2 caractères", "El usuario debe tener al menos 2 caracteres", "ユーザー名は2文字以上");
    add("密码至少 4 位", "Password must be at least 4 characters", "Passwort muss mindestens 4 Zeichen haben", "Le mot de passe doit contenir au moins 4 caractères", "La contraseña debe tener al menos 4 caracteres", "パスワードは4文字以上");
    add("这个用户名已经有人用了", "This username is already taken", "Dieser Benutzername ist bereits vergeben", "Ce nom d'utilisateur est déjà pris", "Este usuario ya está en uso", "このユーザー名はすでに使われています");
    add("邀请码不正确", "Invalid invite code", "Ungültiger Einladungscode", "Code d'invitation incorrect", "Código de invitación incorrecto", "招待コードが正しくありません");
    add("请输入邀请码", "Enter your invite code", "Einladungscode eingeben", "Saisissez votre code d'invitation", "Introduce tu código de invitación", "招待コードを入力");
    add("账号已被封禁，无法找回密码", "This account is banned and cannot reset its password", "Dieses Konto ist gesperrt und kann das Passwort nicht zurücksetzen", "Ce compte est banni et ne peut pas réinitialiser son mot de passe", "Esta cuenta está bloqueada y no puede restablecer la contraseña", "このアカウントは停止中のためパスワードを再設定できません");
    add("该账号尚未绑定邮箱，暂不支持找回密码", "This account has no email bound, so password recovery is unavailable", "Für dieses Konto ist keine E-Mail hinterlegt", "Ce compte n'a pas d'e-mail associé", "Esta cuenta no tiene correo vinculado", "このアカウントにはメールアドレスが登録されていません");
    add("这个邮箱今天发送验证码的次数太多了，请明天再试", "Too many codes sent to this email today. Try again tomorrow.", "Heute wurden zu viele Codes an diese E-Mail gesendet. Morgen erneut versuchen.", "Trop de codes envoyés à cet e-mail aujourd'hui. Réessayez demain.", "Se han enviado demasiados códigos a este correo hoy. Inténtalo mañana.", "このメールへの本日の送信回数が上限に達しました。明日お試しください。");
    add("当前网络发送验证码太频繁，请稍后再试", "Too many codes requested from this network. Please try again later.", "Zu viele Codes aus diesem Netzwerk angefordert. Bitte später erneut versuchen.", "Trop de codes demandés depuis ce réseau. Réessayez plus tard.", "Se han solicitado demasiados códigos desde esta red. Inténtalo más tarde.", "このネットワークからの送信回数が多すぎます。しばらくしてからお試しください。");
    add("今日验证码发送量已达上限，请明天再试", "Daily verification code limit reached. Try again tomorrow.", "Tageslimit für Bestätigungscodes erreicht. Morgen erneut versuchen.", "Limite quotidienne de codes atteinte. Réessayez demain.", "Se alcanzó el límite diario de códigos. Inténtalo mañana.", "本日の認証コード送信上限に達しました。明日お試しください。");
    add("登录已失效，请重新登录", "Your session has expired. Please sign in again.", "Sitzung abgelaufen. Bitte erneut anmelden.", "Session expirée. Veuillez vous reconnecter.", "Sesión caducada. Inicia sesión de nuevo.", "ログインの有効期限が切れました。再度ログインしてください。");
    add("网络出错了，请稍后再试", "Network error. Please try again later.", "Netzwerkfehler. Bitte später erneut versuchen.", "Erreur réseau. Réessayez plus tard.", "Error de red. Inténtalo más tarde.", "ネットワークエラーです。後でもう一度お試しください。");
  })();

  /* ---- 浏览器侧轻量临时邮箱规则（与 shared/email-policy.js 保持一致，后端仍会再次校验） ---- */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var TEMP_DOMAINS = new Set([
    "10minutemail.com", "10minutemail.net", "10minutemail.org", "20minutemail.com", "10mail.org", "20mail.it", "30minutemail.com",
    "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamail.biz", "guerrillamailblock.com",
    "sharklasers.com", "grr.la", "spam4.me", "pokemail.net", "mailinator.com", "mailinator.net", "mailinator.org", "mailinator2.com", "mailsac.com",
    "yopmail.com", "yopmail.fr", "yopmail.net", "yopmail.org", "temp-mail.org", "temp-mail.io", "tempmail.com", "tempmail.net", "tempmail.org", "tempmailo.com",
    "temporarymail.com", "temporary-mail.net", "tempr.email", "tempinbox.com", "tempinbox.co", "throwawaymail.com", "throwaway.email", "trashmail.com", "trashmail.de", "trashmail.net",
    "trash-mail.com", "trash-email.com", "discard.email", "disposablemail.com", "fakeinbox.com", "mailnesia.com", "maildrop.cc", "mailcatch.com", "mailmetrash.com",
    "mail-temp.com", "mailtemp.net", "mailpoof.com", "mailbox52.ga", "mailbox.org.temp", "getnada.com", "nada.email", "getairmail.com", "airmail.cc",
    "dispostable.com", "mintemail.com", "spambox.us", "spambox.club", "mohmal.com", "mohmal.im", "burnermail.io", "burnermail.com",
    "1secmail.com", "1secmail.net", "1secmail.org", "1secmail.cc", "mail.tm", "mail.gw", "moakt.com", "emailondeck.com", "dropmail.me",
    "inboxkitten.com", "inboxbear.com", "mailforspam.com", "spamgourmet.com", "mytemp.email", "mytempemail.com", "tmpmail.org", "tmpmail.net", "tmpeml.com",
    "linshiyouxiang.net", "linshiyouxiang.com", "linshi-mail.com", "linshiyou.com", "owlmail.org", "mail7.io", "smailpro.com", "fexpost.com", "fexpost.org",
    "cock.li", "cock.email", "firemail.cc", "danwin1210.de", "wearelegion.net", "protonmail.com.temp", "safe-mail.net", "hmamail.com", "meltmail.com",
    "mytrashmail.com", "no-spam.ws", "nospamfor.us", "spamfree24.org", "spam.la", "spamavert.com", "spambog.com", "spamex.com", "spamgourmet.net",
    "trbvm.com", "trbvn.com", "uggsrock.com", "wegwerfmail.de", "wegwerfmail.net", "wh4f.org", "whitehatmail.com", "willhackforfood.biz", "wronghead.com",
  ]);
  var TEMP_PATTERNS = [
    /(^|[.-])(10minutemail|20minutemail|30minutemail|minutemail)([.-]|$)/i,
    /(^|[.-])(temp-?mail|tempmail|tempinbox|tempr|tmpmail|tmpeml|temporary-?mail)([.-]|$)/i,
    /(^|[.-])(throwaway|trash-?mail|trash-?email|discardemail|disposable-?mail|fakeinbox)([.-]|$)/i,
    /(^|[.-])(mailinator|guerrillamail|sharklasers|yopmail|mailnesia|mailcatch|maildrop|mailsac)([.-]|$)/i,
    /(^|[.-])(getnada|nada\.email|dropmail|inboxkitten|1secmail|moakt|mail\.tm|mail\.gw)([.-]|$)/i,
    /(^|[.-])(burnermail|spambox|spamgourmet|mohmal|mailpoof|emailondeck)([.-]|$)/i,
    /(^|[.-])(linshiyouxiang|linshi-?mail|linshiyou|临时邮箱)([.-]|$)/i,
  ];

  function checkEmailLocal(value) {
    var email = String(value || "").trim().toLowerCase().replace(/^mailto:/, "");
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
      return { ok: false, code: "INVALID_EMAIL", error: translateZh("邮箱格式不正确") };
    }
    var at = email.lastIndexOf("@");
    var local = email.slice(0, at);
    var domain = email.slice(at + 1);
    if (!local || local.length > 64 || domain.length > 253 || domain.indexOf(".") < 1) {
      return { ok: false, code: "INVALID_EMAIL", error: translateZh("邮箱格式不正确") };
    }
    var blocked = TEMP_DOMAINS.has(domain);
    if (!blocked) {
      for (var d of TEMP_DOMAINS) {
        if (domain.endsWith("." + d)) { blocked = true; break; }
      }
    }
    if (!blocked) blocked = TEMP_PATTERNS.some(function (re) { return re.test(domain); });
    if (blocked) {
      return {
        ok: false,
        code: "TEMP_EMAIL_BLOCKED",
        error: translateZh("临时邮箱或不常用的一次性邮箱暂不支持发送验证码，请换用常用邮箱"),
      };
    }
    return { ok: true, email: email, domain: domain };
  }

  /* ---- 状态与文案 ---- */
  var view = "login"; // login | register | forgot
  var cooldownUntil = { register: 0, reset: 0 };
  var cooldownTimer = {};
  var sending = { register: false, reset: false };
  var ui = {};

  var ERROR_ZH = {
    TEMP_EMAIL_BLOCKED: "临时邮箱或不常用的一次性邮箱暂不支持发送验证码，请换用常用邮箱",
    INVALID_EMAIL: "邮箱格式不正确",
    CODE_COOLDOWN: "发送太频繁，请稍后再试",
    MAIL_SEND_FAILED: "验证码发送失败，请稍后再试或换用常用邮箱",
    EMAIL_SEND_LIMIT: "这个邮箱今天发送验证码的次数太多了，请明天再试",
    IP_SEND_LIMIT: "当前网络发送验证码太频繁，请稍后再试",
    MAIL_DAILY_LIMIT: "今日验证码发送量已达上限，请明天再试",
    CODE_INVALID: "验证码不正确",
    CODE_EXPIRED: "验证码不存在或已过期，请重新发送",
    CODE_TOO_MANY_ATTEMPTS: "验证码错误次数过多，请重新发送",
    USER_EMAIL_MISMATCH: "用户名或邮箱不匹配",
    INVALID_INVITE: "邀请码不正确",
    ACCOUNT_BANNED: "账号已被封禁，无法找回密码",
    NO_EMAIL_BOUND: "该账号尚未绑定邮箱，暂不支持找回密码",
  };

  function localizedError(data) {
    var code = data && data.code;
    if (code && ERROR_ZH[code]) return translateZh(ERROR_ZH[code]);
    var msg = (data && data.error) || "";
    if (msg && lang() === "zh-CN") return msg;
    for (var zh in ERROR_ZH) {
      if (ERROR_ZH[zh] === msg) return translateZh(msg);
    }
    return msg || translateZh("网络出错了，请稍后再试");
  }

  function jsonError(data, status) {
    return new Response(JSON.stringify(data), {
      status: status || 400,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  function setStatus(el, msg, kind) {
    if (!el) return;
    el.textContent = msg || "";
    el.className = "auth-email-status" + (kind ? " " + kind : "");
    el.hidden = !msg;
  }

  function injectUI() {
    var form = $("authForm");
    var password = $("passwordInput");
    if (!form || !password || $("emailField")) return;
    var passwordField = password.closest(".field");
    var anchor = passwordField || $("authError");

    var emailField = document.createElement("label");
    emailField.className = "field";
    emailField.id = "emailField";
    emailField.hidden = true;
    emailField.innerHTML =
      '<span>邮箱</span>' +
      '<input id="emailInput" name="email" type="email" maxlength="254" placeholder="请输入邮箱" autocomplete="email" />';

    var codeField = document.createElement("label");
    codeField.className = "field";
    codeField.id = "codeField";
    codeField.hidden = true;
    codeField.innerHTML =
      '<span>邮箱验证码</span>' +
      '<div class="email-code-row">' +
        '<input id="emailCodeInput" name="code" type="text" inputmode="numeric" maxlength="6" placeholder="6 位数字" autocomplete="one-time-code" />' +
        '<button type="button" id="sendCodeBtn" class="btn btn-ghost email-code-btn" data-no-i18n>发送验证码</button>' +
      '</div>';

    form.insertBefore(emailField, anchor);
    form.insertBefore(codeField, anchor);

    var status = document.createElement("p");
    status.id = "emailStatus";
    status.className = "auth-email-status";
    status.setAttribute("data-no-i18n", "1");
    status.hidden = true;
    var errorEl = $("authError");
    form.insertBefore(status, errorEl || null);

    var forgotRow = document.createElement("p");
    forgotRow.className = "forgot-link-row";
    forgotRow.id = "forgotLinkRow";
    forgotRow.innerHTML = '<button type="button" id="forgotLink" class="forgot-link-btn">忘记密码？</button>';
    form.parentNode.insertBefore(forgotRow, form.nextSibling);

    var panel = document.createElement("div");
    panel.id = "forgotPanel";
    panel.hidden = true;
    panel.innerHTML =
      '<form id="forgotForm">' +
        '<label class="field"><span>用户名</span><input id="forgotUsername" name="forgotUsername" type="text" maxlength="20" placeholder="注册时的用户名" autocomplete="username" /></label>' +
        '<label class="field"><span>邮箱</span><input id="forgotEmail" name="forgotEmail" type="email" maxlength="254" placeholder="请输入邮箱" autocomplete="email" /></label>' +
        '<label class="field"><span>邮箱验证码</span><div class="email-code-row">' +
          '<input id="forgotCode" name="forgotCode" type="text" inputmode="numeric" maxlength="6" placeholder="6 位数字" autocomplete="one-time-code" />' +
          '<button type="button" id="forgotSendBtn" class="btn btn-ghost email-code-btn" data-no-i18n>发送验证码</button>' +
        '</div></label>' +
        '<label class="field"><span>新密码</span><input id="forgotPassword" name="forgotPassword" type="password" maxlength="64" placeholder="至少 4 位" autocomplete="new-password" /></label>' +
        '<p class="auth-email-status" id="forgotStatus" data-no-i18n hidden></p>' +
        '<p class="form-error" id="forgotError" hidden></p>' +
        '<div class="forgot-actions">' +
          '<button type="submit" class="btn btn-primary" id="forgotSubmit">重置密码</button>' +
          '<button type="button" class="btn btn-ghost" id="forgotBack">返回登录</button>' +
        '</div>' +
      '</form>';
    var switchRow = $("switchMode") ? $("switchMode").closest(".modal-switch") : null;
    if (switchRow && switchRow.parentNode) switchRow.parentNode.insertBefore(panel, switchRow.nextSibling);
    else form.parentNode.appendChild(panel);

    // 补上「注册时的用户名」的翻译
    var dict = (window.__LAMB_I18N_DATA = window.__LAMB_I18N_DATA || {});
    if (!dict["注册时的用户名"]) {
      dict["注册时的用户名"] = ["Username you registered", "Bei der Registrierung verwendeter Benutzername", "Nom d'utilisateur utilisé à l'inscription", "Usuario usado al registrarse", "登録時のユーザー名"];
    }
    if (!dict["请输入用户名"]) {
      dict["请输入用户名"] = ["Enter your username", "Benutzername eingeben", "Saisissez votre nom d'utilisateur", "Introduce tu usuario", "ユーザー名を入力"];
    }

    ui = {
      modal: $("authModal"),
      title: $("authTitle"),
      sub: $("authSub"),
      submit: $("authSubmit"),
      form: form,
      emailField: emailField,
      emailInput: $("emailInput"),
      codeField: codeField,
      codeInput: $("emailCodeInput"),
      sendBtn: $("sendCodeBtn"),
      status: status,
      forgotRow: forgotRow,
      forgotLink: $("forgotLink"),
      panel: panel,
      forgotForm: $("forgotForm"),
      forgotUsername: $("forgotUsername"),
      forgotEmail: $("forgotEmail"),
      forgotCode: $("forgotCode"),
      forgotSendBtn: $("forgotSendBtn"),
      forgotPassword: $("forgotPassword"),
      forgotStatus: $("forgotStatus"),
      forgotError: $("forgotError"),
      forgotSubmit: $("forgotSubmit"),
      forgotBack: $("forgotBack"),
    };
  }

  function setButtonLabel(btn, purpose) {
    if (!btn) return;
    var remain = Math.max(0, Math.ceil((cooldownUntil[purpose] - Date.now()) / 1000));
    if (sending[purpose]) {
      btn.disabled = true;
      btn.textContent = translateZh("发送中…");
    } else if (remain > 0) {
      btn.disabled = true;
      btn.textContent = cooldownText(remain);
    } else {
      btn.disabled = false;
      btn.textContent = translateZh("发送验证码");
    }
  }

  function startCooldown(purpose, seconds) {
    cooldownUntil[purpose] = Date.now() + Math.max(1, Number(seconds) || 60) * 1000;
    var btn = purpose === "register" ? ui.sendBtn : ui.forgotSendBtn;
    setButtonLabel(btn, purpose);
    if (cooldownTimer[purpose]) clearInterval(cooldownTimer[purpose]);
    cooldownTimer[purpose] = setInterval(function () {
      setButtonLabel(btn, purpose);
      if (Date.now() >= cooldownUntil[purpose]) {
        clearInterval(cooldownTimer[purpose]);
        cooldownTimer[purpose] = 0;
      }
    }, 250);
  }

  function syncUI() {
    if (!ui.form) return;
    window.__lambAuthMode = view;
    var isRegister = view === "register";
    var isForgot = view === "forgot";

    ui.emailField.hidden = !isRegister;
    ui.codeField.hidden = !isRegister;
    if (ui.emailInput) ui.emailInput.required = isRegister;
    if (ui.codeInput) ui.codeInput.required = isRegister;
    ui.form.hidden = isForgot;
    var switchRow = $("switchMode") ? $("switchMode").closest(".modal-switch") : null;
    if (switchRow) switchRow.hidden = isForgot;
    ui.forgotRow.hidden = view !== "login";
    ui.panel.hidden = !isForgot;
    var inviteField = $("inviteField");
    if (inviteField) inviteField.hidden = !isRegister;
    var inviteInput = $("inviteInput");
    if (inviteInput && !isRegister) inviteInput.value = "";

    if (isRegister) {
      if (ui.title) ui.title.textContent = translateZh("注册");
      if (ui.sub) ui.sub.textContent = translateZh("填写邮箱并验证验证码，验证后完成注册");
      if (ui.submit) ui.submit.textContent = translateZh("注册并登录");
      var swText = $("switchText"), swBtn = $("switchMode");
      if (swText) swText.textContent = translateZh("已经有账号？");
      if (swBtn) swBtn.textContent = translateZh("去登录");
    } else if (isForgot) {
      if (ui.title) ui.title.textContent = translateZh("找回密码");
      if (ui.sub) ui.sub.textContent = translateZh("通过注册邮箱验证码重置密码");
    } else {
      if (ui.title) ui.title.textContent = translateZh("登录");
      if (ui.sub) ui.sub.textContent = translateZh("用户名和密码就行，没账号先注册一个");
      if (ui.submit) ui.submit.textContent = translateZh("登录");
      var st = $("switchText"), sb = $("switchMode");
      if (st) st.textContent = translateZh("还没有账号？");
      if (sb) sb.textContent = translateZh("注册一个");
    }
    setButtonLabel(ui.sendBtn, "register");
    setButtonLabel(ui.forgotSendBtn, "reset");
  }

  function resetModalState() {
    view = "login";
    if (ui.emailInput) ui.emailInput.value = "";
    if (ui.codeInput) ui.codeInput.value = "";
    if (ui.forgotForm) ui.forgotForm.reset();
    setStatus(ui.status, "", "");
    setStatus(ui.forgotStatus, "", "");
    if (ui.forgotError) ui.forgotError.hidden = true;
    if (ui.form) ui.form.hidden = false;
    syncUI();
  }

  async function sendCode(purpose) {
    if (sending[purpose]) return;
    var isRegister = purpose === "register";
    var emailInput = isRegister ? ui.emailInput : ui.forgotEmail;
    var usernameInput = isRegister ? $("usernameInput") : ui.forgotUsername;
    var btn = isRegister ? ui.sendBtn : ui.forgotSendBtn;
    var statusEl = isRegister ? ui.status : ui.forgotStatus;
    var emailCheck = checkEmailLocal(emailInput ? emailInput.value : "");
    if (!emailCheck.ok) {
      setStatus(statusEl, emailCheck.error, "err");
      if (emailInput) emailInput.focus();
      return;
    }
    var username = String((usernameInput && usernameInput.value) || "").trim();
    if (isRegister && username.length < 2) {
      setStatus(statusEl, translateZh("用户名至少 2 个字符"), "err");
      return;
    }
    if (!isRegister && !username) {
      setStatus(statusEl, translateZh("请输入用户名"), "err");
      return;
    }
    sending[purpose] = true;
    setStatus(statusEl, "", "");
    setButtonLabel(btn, purpose);
    try {
      var res = await prevFetch(API_BASE + "/api/email/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: emailCheck.email, purpose: purpose, username: username }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.ok) {
        if (data && data.code === "CODE_COOLDOWN" && data.retryAfter) startCooldown(purpose, data.retryAfter);
        throw new Error(localizedError(data));
      }
      setStatus(statusEl, translateZh("验证码已发送，请查收邮箱（10 分钟内有效）"), "ok");
      startCooldown(purpose, Number(data.cooldown) || 60);
    } catch (err) {
      setStatus(statusEl, err.message || translateZh("网络出错了，请稍后再试"), "err");
    } finally {
      sending[purpose] = false;
      if (Date.now() >= cooldownUntil[purpose]) setButtonLabel(btn, purpose);
      else setButtonLabel(btn, purpose);
    }
  }

  async function submitForgot(e) {
    e.preventDefault();
    var username = String(ui.forgotUsername.value || "").trim();
    var emailCheck = checkEmailLocal(ui.forgotEmail.value);
    var code = String(ui.forgotCode.value || "").trim();
    var password = ui.forgotPassword.value || "";
    var errEl = ui.forgotError;
    function showErr(msg) {
      errEl.textContent = msg;
      errEl.hidden = false;
    }
    errEl.hidden = true;
    if (username.length < 2) return showErr(translateZh("用户名至少 2 个字符"));
    if (!emailCheck.ok) return showErr(emailCheck.error);
    if (!/^\d{6}$/.test(code)) return showErr(translateZh("请输入 6 位邮箱验证码"));
    if (password.length < 4) return showErr(translateZh("密码至少 4 位"));

    ui.forgotSubmit.disabled = true;
    var oldLabel = ui.forgotSubmit.textContent;
    ui.forgotSubmit.textContent = translateZh("发送中…");
    try {
      var res = await prevFetch(API_BASE + "/api/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username, email: emailCheck.email, code: code, newPassword: password }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.ok) throw new Error(localizedError(data));
      ui.forgotForm.reset();
      setStatus(ui.forgotStatus, translateZh("密码已重置，请重新登录"), "ok");
      setTimeout(function () {
        view = "login";
        syncUI();
        setStatus(ui.status, translateZh("密码已重置，请重新登录"), "ok");
        if ($("usernameInput")) $("usernameInput").value = username;
        if ($("passwordInput")) $("passwordInput").focus();
      }, 650);
    } catch (err) {
      showErr(err.message || translateZh("网络出错了，请稍后再试"));
    } finally {
      ui.forgotSubmit.disabled = false;
      ui.forgotSubmit.textContent = oldLabel;
    }
  }

  var prevFetch = window.fetch.bind(window);

  // 拦截 app.js 发出的注册请求，把邮箱与验证码带上；注册前在本地先做一次临时邮箱预检
  window.fetch = async function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    var isRegister = method === "POST" && /\/api\/register(?:[?#]|$)/.test(url);
    if (isRegister && init && typeof init.body === "string") {
      var payload = null;
      try { payload = JSON.parse(init.body); } catch (_) {}
      if (payload && typeof payload === "object") {
        var email = String((ui.emailInput && ui.emailInput.value) || payload.email || "").trim();
        var code = String((ui.codeInput && ui.codeInput.value) || payload.code || "").trim();
        var check = checkEmailLocal(email);
        if (!check.ok) return jsonError({ ok: false, code: check.code, error: check.error }, 400);
        if (!/^\d{6}$/.test(code)) {
          return jsonError({ ok: false, code: "CODE_INVALID", error: translateZh("请输入 6 位邮箱验证码") }, 400);
        }
        payload.email = check.email;
        payload.code = code;
        init = Object.assign({}, init, { body: JSON.stringify(payload) });
      }
    }
    return prevFetch(input, init);
  };

  function bind() {
    ui.forgotLink.addEventListener("click", function () {
      view = "forgot";
      syncUI();
      if (ui.forgotUsername) ui.forgotUsername.focus();
    });
    ui.forgotBack.addEventListener("click", function () {
      view = "login";
      if (ui.forgotError) ui.forgotError.hidden = true;
      setStatus(ui.forgotStatus, "", "");
      syncUI();
      var u = $("usernameInput");
      if (u) u.focus();
    });
    ui.sendBtn.addEventListener("click", function () { sendCode("register"); });
    ui.forgotSendBtn.addEventListener("click", function () { sendCode("reset"); });
    ui.forgotForm.addEventListener("submit", submitForgot);

    var sw = $("switchMode");
    if (sw) {
      sw.addEventListener("click", function () {
        setTimeout(function () {
          view = view === "register" ? "login" : "register";
          if (ui.forgotError) ui.forgotError.hidden = true;
          setStatus(ui.status, "", "");
          setStatus(ui.forgotStatus, "", "");
          syncUI();
        }, 0);
      });
    }

    if (window.MutationObserver) {
      var mo = new MutationObserver(function () {
        if (ui.modal && ui.modal.hidden) {
          if (view !== "login" || (ui.emailInput && ui.emailInput.value) || (ui.codeInput && ui.codeInput.value)) resetModalState();
        } else if (ui.modal && !ui.modal.hidden) {
          if (view === "login") syncUI();
        }
      });
      if (ui.modal) mo.observe(ui.modal, { attributes: true, attributeFilter: ["hidden"] });
    }
    window.addEventListener("lamb:languagechange", function () {
      syncUI();
      if (ui.forgotError) ui.forgotError.hidden = true;
    });
  }

  function init() {
    injectUI();
    if (!ui.form) return;
    bind();
    resetModalState();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
