import { escapeHtml } from '../utils/telegram.utils';
import type { ContestPrize } from '../../database/entities/contest.entity';

function formatPrizesBlock(prizes: ContestPrize[]): string {
  if (!prizes || prizes.length === 0) {
    return '<i>Belgilanmagan</i>';
  }
  return [...prizes]
    .sort((a, b) => a.place - b.place)
    .map((p) => {
      const minText =
        p.minReferrals > 0 ? ` (min: <b>${p.minReferrals}</b> ta taklif)` : '';
      return `• <b>${p.place}-o‘rin</b> — ${escapeHtml(p.reward)}${minText}`;
    })
    .join('\n');
}

/**
 * Barcha bot matnlari (o'zbek tilida, lotin alifbosida).
 * Loyihadagi barcha xabarlar, tugmalar va xatolik matnlari shu faylda saqlanadi.
 */
export const UZ_TEXTS = {
  common: {
    errorGeneric: '❌ Texnik xatolik yuz berdi. Iltimos, birozdan so‘ng qayta urinib ko‘ring.',
    accessDenied: '⛔ Sizda ushbu amalni bajarish uchun ruxsat yo‘q.',
    noActiveContest: 'ℹ️ Hozirda faol konkurs mavjud emas. Tez orada yangi konkurs e’lon qilinadi!',
    contestChecking: '⏳ Konkurs natijalari tekshirilmoqda. Tez orada yakuniy natijalar e’lon qilinadi.',
    contestFinished: '🏁 Konkurs yakunlangan. Barcha ishtirokchilarga rahmat!',
    bannedUser: '🚫 Siz konkurs qoidalarini buzganingiz sababli diskvalifikatsiya qilingansiz.',
    back: '⬅️ Orqaga',
    cancel: '❌ Bekor qilish',
    confirm: '✅ Tasdiqlash',
  },

  menu: {
    welcomeMain: '🎉 Xush kelibsiz! Konkursda ishtirok etish uchun quyidagi menyudan foydalaning:',
    myResult: '📊 Mening natijam',
    myLink: '🔗 Mening havolam',
    rating: '🏆 Reyting',
    rules: '📜 Qoidalar',
    adminPanel: '🛠 Admin panel',
  },

  captcha: {
    prompt: (a: number, b: number) =>
      `🤖 Bot emasligingizni tasdiqlash uchun misolni yeching:\n\n<b>${a} + ${b} = ?</b>`,
    wrongAttempt: (attemptsLeft: number) =>
      `❌ Noto‘g‘ri javob! Qolgan urinishlar soni: ${attemptsLeft}`,
    blocked: (minutes: number) =>
      `⏳ Siz 3 marta noto‘g‘ri javob berdingiz. ${minutes} daqiqa kuting va qayta urinib ko‘ring.`,
    expired: '⌛ Captcha vaqti tugadi. Yangi misol yuborilmoqda...',
    passed: '✅ Captcha muvaffaqiyatli yechildi!',
    requiredFirst: '⚠️ Avval captchani yechishingiz kerak. /start buyrug‘ini bosing.',
  },

  subscription: {
    listPrompt:
      '📢 Konkursda qatnashish uchun quyidagi kanallarga obuna bo‘ling va «✅ Tekshirish» tugmasini bosing:',
    partial: (total: number, subscribed: number, remaining: number) =>
      `📊 ${total} kanaldan ${subscribed} tasiga obuna bo‘ldingiz, yana ${remaining} tasi qoldi. Quyidagi kanallarga obuna bo‘ling:`,
    checkButton: '✅ Tekshirish',
    success: '🎉 Barcha kanallarga obuna bo‘ldingiz! Endi konkursda ishtirok etishingiz mumkin.',
    mustSubscribeFirst: '⚠️ Avval barcha majburiy kanallarga obuna bo‘ling.',
  },

  referral: {
    myLinkMessage: (link: string, count: number) =>
      `🔗 <b>Sizning taklif havolangiz:</b>\n${link}\n\n` +
      `👥 Tasdiqlangan takliflaringiz: <b>${count}</b> ta\n\n` +
      `ℹ️ Do‘stingiz havola orqali kirib barcha kanallarga obuna bo‘lgach, 24 soat davomida chiqib ketmasa taklifingiz tasdiqlanadi.`,
    myResultMessage: (
      confirmed: number,
      pending: number,
      cancelled: number,
      minForMoney: number,
      minForBook: number,
    ) => {
      let msg =
        `📊 <b>Sizning natijangiz:</b>\n\n` +
        `✅ Tasdiqlangan: <b>${confirmed}</b> ta\n` +
        `⏳ Kutilmoqda (24 soat): <b>${pending}</b> ta\n` +
        `❌ Bekor qilingan: <b>${cancelled}</b> ta\n`;
      if (minForMoney > 0 || minForBook > 0) {
        msg += '\n🎯 <b>Minimal chegaralar:</b>\n';
        if (minForBook > 0) {
          msg += `📚 Kitob uchun: ${confirmed}/${minForBook}\n`;
        }
        if (minForMoney > 0) {
          msg += `💵 Pul mukofoti uchun: ${confirmed}/${minForMoney}\n`;
        }
      }
      return msg;
    },
    rulesMessage:
      '📜 <b>Konkurs qoidalari:</b>\n\n' +
      '1. Konkursda qatnashish uchun barcha majburiy kanallarga obuna bo‘lish shart.\n' +
      '2. Taklif qilingan do‘stingiz barcha kanallarga obuna bo‘lgandan so‘ng 24 soat davomida kanallardan chiqib ketmasa, taklif tasdiqlanadi.\n' +
      '3. Agar taklif qilingan foydalanuvchi konkursdan avval ham barcha kanallarga a’zo bo‘lgan bo‘lsa, taklif hisoblanmaydi.\n' +
      '4. Konkurs yakunlanishidan kamida 24 soat oldin obuna bo‘lmagan takliflar hisobga olinmaydi.\n' +
      '5. Sun’iy yo‘l bilan (nakrutka, botlar orqali) taklif yig‘ish taqiqlanadi va diskvalifikatsiyaga olib keladi.',
  },

  rating: {
    title: '🏆 <b>Top-30 reyting:</b>\n\n',
    row: (rank: number, maskedName: string, score: number) =>
      `${rank}. ${maskedName} — <b>${score}</b> ta\n`,
    myRank: (rank: number, score: number) =>
      `\n👤 <b>Sizning o‘rningiz:</b> ${rank}-o‘rin (<b>${score}</b> ta)`,
    notInRating: '\nℹ️ Siz hali reytingda yo‘qsiz.',
    empty: '🏆 Hozircha reytingda hech kim yo‘q.',
  },

  alerts: {
    botDemoted: (channelTitle: string, chatId: string) =>
      `⚠️ <b>Diqqat!</b> Bot <b>${escapeHtml(channelTitle)}</b> (<code>${escapeHtml(chatId)}</code>) kanalida adminlikdan olindi! Obuna tekshiruvi ishlamasligi mumkin.`,
    referralSurge: (
      referrerId: string,
      count: number,
      windowMinutes: number,
    ) =>
      `🚨 <b>Keskin o‘sish aniqlandi!</b>\n\n` +
      `👤 Foydalanuvchi ID: <code>${referrerId}</code>\n` +
      `📈 Oxirgi ${windowMinutes} daqiqada <b>${count}</b> ta tasdiqlangan taklif.\n` +
      `Tekshirib ko‘rish tavsiya etiladi.`,
  },

  admin: {
    panelTitle: '🛠 <b>Admin panel</b>\nKerakli bo‘limni tanlang:',
    btnContests: '🏆 Konkurs boshqaruvi',
    btnChannels: '📢 Kanallar',
    btnUserLookup: '🔍 User tekshirish',
    btnBroadcast: '📣 Xabar yuborish',
    btnAdmins: '👮‍♂️ Adminlar',

    contestInfo: (
      id: number,
      status: string,
      startsAt: string,
      endsAt: string,
      minMoney: number,
      minBook: number,
      prizes: ContestPrize[] = [],
    ) =>
      `🏆 <b>Konkurs #${id}</b>\n` +
      `Holati: <b>${status}</b>\n` +
      `Boshlanish: <code>${startsAt}</code>\n` +
      `Tugash: <code>${endsAt}</code>\n` +
      `Min (pul): <b>${minMoney}</b> | Min (kitob): <b>${minBook}</b>\n\n` +
      `🎁 <b>Sovrinlar:</b>\n${formatPrizesBlock(prizes)}`,
    rulesPrizesSection: (prizes: ContestPrize[]) =>
      `\n\n🎁 <b>Konkurs sovrinlari:</b>\n${formatPrizesBlock(prizes)}`,
    noContestYet: 'ℹ️ Hozircha birorta konkurs yaratilmagan.',
    btnCreateContest: '➕ Yangi konkurs',
    btnActivateContest: '▶️ Faollashtirish',
    btnStopContest: '⏹ Konkursni yakunlash',
    contestAlreadyActive: '⚠️ Allaqachon faol konkurs mavjud. Avval uni yakunlang.',
    contestAlreadyFinishing: 'ℹ️ Ushbu konkurs allaqachon tekshirilmoqda yoki yakunlangan.',
    contestCreated: (id: number) =>
      `✅ Konkurs #${id} (<code>draft</code>) yaratildi. Endi uni faollashtirishingiz mumkin.`,
    contestActivated: (id: number) => `▶️ Konkurs #${id} faollashtirildi!`,
    contestCheckingStarted: (id: number) =>
      `⏳ Konkurs #${id} tekshirish (<code>checking</code>) bosqichiga o‘tdi...`,
    contestFinishedSummary: (
      id: number,
      confirmedPending: number,
      cancelledConfirmed: number,
    ) =>
      `🏁 <b>Konkurs #${id} yakunlandi (finished)!</b>\n\n` +
      `✅ Yakuniy tekshiruvda tasdiqlangan pendinglar: <b>${confirmedPending}</b>\n` +
      `❌ Kanaldan chiqqani uchun bekor qilinganlar: <b>${cancelledConfirmed}</b>\n` +
      `🔒 Natijalar muzlatildi.`,
    askContestTimes:
      '📅 Konkurs boshlanish va tugash vaqtini (Asia/Tashkent) quyidagi formatda yuboring:\n\n' +
      '<code>DD.MM.YYYY,DD.MM.YYYY,HH:mm</code>\n' +
      'Masalan: <code>25.12.2026,25.01.2027,23:55</code>\n' +
      '(Ixtiyoriy: boshlanish soati bilan — <code>25.12.2026 10:00,25.01.2027,23:55</code>)',
    askContestThresholds:
      '🎯 Minimal taklif chegaralarini kiriting (standart 0 = o‘chiq):\n\n' +
      '<code>min_pul min_kitob</code>\nMasalan: <code>10 5</code> yoki <code>0 0</code>',
    askContestChannels: (channelsText: string) =>
      `📢 <b>Majburiy obuna kanallari bormi?</b>\n\n${channelsText}\n\n` +
      `Kerakli kanallarni qo‘shing yoki o‘chiring, so‘ng davom eting:`,
    btnContinueWithChannels: '✅ Davom etish (kanallar tayyor)',
    btnContinueWithoutChannels: '⏭ Kanallarsiz davom etish',
    askPrizeCount:
      '🎁 <b>Nechta o‘ringa sovrin/mukofot beriladi?</b>\n\n' +
      'Raqam yuboring (masalan: <code>5</code> yoki <code>10</code>).\n' +
      'Sovrinsiz davom etish uchun <code>0</code> yuboring:',
    invalidPrizeCount: '❌ 0 dan 50 gacha bo‘lgan butun son kiriting.',
    askPrizeForPlace: (place: number) =>
      `🎁 <b>${place}-o‘rin</b> sovrini (va ixtiyoriy minimal taklif soni) ni yuboring:\n\n` +
      `Faqat sovrin: <code>500 000 so‘m</code> yoki <code>Kitob</code>\n` +
      `Minimal taklif bilan: <code>500 000 so‘m | 123</code>`,
    confirmPrizeForPlace: (prize: ContestPrize) => {
      const minLine =
        prize.minReferrals > 0
          ? `\n👥 Min taklif: <b>${prize.minReferrals}</b> ta`
          : '';
      return (
        `🔎 <b>${prize.place}-o‘rin sovrinini tasdiqlang:</b>\n\n` +
        `🎁 Sovrin: <b>${escapeHtml(prize.reward)}</b>${minLine}`
      );
    },
    btnEditPrize: '✏️ O‘zgartirish',
    btnEditTimes: '✏️ Vaqt',
    btnEditThresholds: '✏️ Chegaralar',
    btnEditChannels: '📢 Kanallar',
    btnEditPrizeCount: '🔢 O‘rinlar soni',
    btnConfirmAndStartContest: '🚀 Tasdiqlash va boshlash',
    btnConfirmAndSaveDraft: '✅ Tasdiqlash (draft saqlash)',
    contestWizardSummary: (params: {
      startsAt: string;
      endsAt: string;
      minForMoney: number;
      minForBook: number;
      channels: Array<{ title: string; chatId: string }>;
      prizes: ContestPrize[];
    }) => {
      const chText =
        params.channels.length === 0
          ? '<i>Yo‘q</i>'
          : params.channels
              .map(
                (c, i) =>
                  `${i + 1}. <b>${escapeHtml(c.title)}</b> (<code>${escapeHtml(c.chatId)}</code>)`,
              )
              .join('\n');
      return (
        `📋 <b>Konkurs ma’lumotlarini tekshiring:</b>\n\n` +
        `📅 Boshlanish: <code>${escapeHtml(params.startsAt)}</code>\n` +
        `📅 Tugash: <code>${escapeHtml(params.endsAt)}</code>\n` +
        `🎯 Min (pul): <b>${params.minForMoney}</b> | Min (kitob): <b>${params.minForBook}</b>\n\n` +
        `📢 <b>Majburiy kanallar:</b>\n${chText}\n\n` +
        `🎁 <b>Sovrinlar (${params.prizes.length} ta o‘rin):</b>\n${formatPrizesBlock(params.prizes)}\n\n` +
        `Hammasi to‘g‘ri bo‘lsa tasdiqlang yoki kerakli qismni tahrirlang:`
      );
    },
    contestCreatedAndStarted: (id: number) =>
      `🚀 <b>Konkurs #${id} yaratildi va faollashtirildi!</b>`,
    wizardExpired: '⌛ Konkurs yaratish jarayoni vaqti tugadi. Qaytadan boshlang.',
    invalidFormat: '❌ Noto‘g‘ri format. Iltimos, ko‘rsatilgan formatda qayta kiriting.',

    channelsLocked:
      '🔒 Faol konkurs vaqtida kanallar ro‘yxatini o‘zgartirish mumkin emas.',
    channelsTitle: '📢 <b>Majburiy kanallar:</b>\n\n',
    noChannels: '📢 Hozircha majburiy kanallar yo‘q.',
    btnAddChannel: '➕ Kanal qo‘shish',
    btnRemoveChannel: '🗑 O‘chirish',
    askChannelInput:
      '📢 Kanalni qo‘shish uchun <code>chat_id</code> (yoki <code>@username</code>) va invite havolani yuboring:\n\n' +
      'Public kanal uchun: <code>@kanalim</code>\n' +
      'Private kanal uchun: <code>-1001234567890 https://t.me/+AbCdEfG</code>\n\n' +
      '⚠️ Bot ushbu kanalda <b>admin</b> bo‘lishi shart!',
    botNotAdminInChannel:
      '❌ Bot ushbu kanalda admin emas (yoki kanal topilmadi / invite havola noto‘g‘ri). Avval botni kanalga admin qiling.',
    invalidInviteLink:
      '❌ Invite havola noto‘g‘ri formatda. Havola https:// bilan boshlanishi kerak.',
    channelAdded: (title: string, chatId: string) =>
      `✅ Kanal qo‘shildi: <b>${escapeHtml(title)}</b> (<code>${escapeHtml(chatId)}</code>)`,
    channelRemoved: '🗑 Kanal o‘chirildi.',

    askUserLookup:
      '🔍 Foydalanuvchi ID (masalan: <code>123456789</code>) yoki username (masalan: <code>@username</code>) yuboring:',
    userNotFound: '❌ Foydalanuvchi bazadan topilmadi.',
    btnBanUser: '🚫 Diskvalifikatsiya',
    btnUnbanUser: '✅ Banni ochish',
    btnSendDirectMsg: '✉️ Xabar yuborish',
    userBanned: '🚫 Foydalanuvchi diskvalifikatsiya qilindi.',
    userUnbanned: '✅ Foydalanuvchi bani olib tashlandi.',

    adminsTitle: '👮‍♂️ <b>Adminlar ro‘yxati:</b>\n\n',
    superAdminsHeading: '👑 <b>Bosh adminlar (.env):</b>\n',
    addedAdminsHeading: '\n👮‍♂️ <b>Qo‘shilgan adminlar:</b>\n',
    noAddedAdmins: '<i>Yo‘q</i>\n',
    userInspectionSummary: (params: {
      id: string;
      fullName: string;
      username: string | null;
      isBlocked: boolean;
      subSummary: string;
      contestId?: number;
      status?: string;
      captchaPassed?: boolean;
      wasMemberBefore?: boolean;
      isBanned?: boolean;
      confirmed?: number;
      pending?: number;
      cancelled?: number;
      hasParticipant: boolean;
    }) =>
      `👤 <b>Foydalanuvchi ma’lumotlari:</b>\n\n` +
      `🆔 ID: <code>${escapeHtml(params.id)}</code>\n` +
      `📛 Ism: <b>${escapeHtml(params.fullName)}</b>\n` +
      `🔗 Username: ${params.username ? `@${escapeHtml(params.username)}` : '<i>yo‘q</i>'}\n` +
      `🚫 Botni bloklagan: ${params.isBlocked ? 'Ha' : 'Yo‘q'}\n` +
      `📢 Obunalar: <b>${escapeHtml(params.subSummary)}</b>\n\n` +
      (params.hasParticipant
        ? `🏆 <b>Konkurs #${params.contestId}:</b>\n` +
          `• Holat: <code>${escapeHtml(params.status ?? '')}</code>\n` +
          `• Captcha: ${params.captchaPassed ? '✅' : '❌'}\n` +
          `• Oldindan a’zo: ${params.wasMemberBefore ? 'Ha' : 'Yo‘q'}\n` +
          `• Ban: ${params.isBanned ? '🚫 Ha' : 'Yo‘q'}\n` +
          `• Takliflar: ✅ ${params.confirmed ?? 0} | ⏳ ${params.pending ?? 0} | ❌ ${params.cancelled ?? 0}`
        : `ℹ️ Konkursda ishtirok etmagan.`),
    subCheckFailed: 'Tekshirib bo‘lmadi',
    subCheckCount: (subscribed: number, total: number) =>
      `${subscribed}/${total} kanalga obuna`,
    broadcastAlreadyStarted: 'ℹ️ Ushbu xabar yuborish allaqachon boshlangan yoki bekor qilingan.',
    broadcastCannotCancel: 'ℹ️ Ushbu xabar yuborishni bekor qilib bo‘lmaydi (allaqachon boshlangan yoki yakunlangan).',
    copyMessageFailed: '❌ Xabarni nusxalab bo‘lmadi. Boshqa xabar yuborib ko‘ring.',
    btnAddAdmin: '➕ Admin qo‘shish',
    btnRemoveAdmin: '🗑 Admin o‘chirish',
    askAdminId:
      '👮‍♂️ Qo‘shiladigan adminning username’ini yuboring (masalan: <code>@salim</code>):',
    askRemoveAdminId:
      '🗑 O‘chiriladigan adminning username’ini yuboring (masalan: <code>@salim</code>):',
    adminUserNotFound:
      '❌ Foydalanuvchi bazadan topilmadi. Avval ushbu foydalanuvchi botga /start bosishi kerak.',
    adminAdded: (label: string, id: string) =>
      `✅ Admin qo‘shildi: <b>${escapeHtml(label)}</b> (<code>${escapeHtml(id)}</code>)`,
    adminRemoved: (label: string, id: string) =>
      `🗑 Admin o‘chirildi: <b>${escapeHtml(label)}</b> (<code>${escapeHtml(id)}</code>)`,
    adminNotInList: 'ℹ️ Ushbu foydalanuvchi adminlar ro‘yxatida topilmadi.',
    cannotRemoveSuperAdmin: '⚠️ Bosh adminni o‘chirib bo‘lmaydi.',
    cancelledAction: '❌ Amal bekor qilindi.',

    askBroadcastMessage:
      '📣 Barcha foydalanuvchilarga yuboriladigan xabarni (matn, rasm, video va h.k.) yuboring:',
    askDirectMessage: (userId: string) =>
      `✉️ <code>${userId}</code> foydalanuvchisiga yuboriladigan xabarni yuboring:`,
    confirmBroadcast: (count: number) =>
      `📣 Yuqoridagi xabar <b>${count}</b> ta foydalanuvchiga yuboriladi. Tasdiqlaysizmi?`,
    confirmDirectMessage: (userId: string) =>
      `✉️ Yuqoridagi xabar <code>${userId}</code> foydalanuvchisiga yuboriladi. Tasdiqlaysizmi?`,
    broadcastStarted: (id: number, count: number) =>
      `🚀 Xabar yuborish (#${id}) boshlandi! Qabul qiluvchilar: <b>${count}</b> ta.`,
    directMessageSent: '✅ Xabar foydalanuvchiga yuborildi.',
    directMessageFailed: '❌ Xabarni yuborib bo‘lmadi (foydalanuvchi botni bloklagan bo‘lishi mumkin).',
    broadcastReport: (
      id: number,
      sent: number,
      blocked: number,
      failed: number,
    ) =>
      `📊 <b>Xabar yuborish (#${id}) yakunlandi!</b>\n\n` +
      `✅ Yuborildi: <b>${sent}</b>\n` +
      `🚫 Bloklagan (403): <b>${blocked}</b>\n` +
      `❌ Xato: <b>${failed}</b>`,
  },
} as const;
