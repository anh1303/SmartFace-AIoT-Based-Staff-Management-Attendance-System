const POLICY = /\b(?:quy dinh|noi quy|chinh sach|quy trinh|dieu \d+)\b/;
const GROUNDED_TOPIC = /\b(?:ot|tang ca|lam them gio|lam tron|di muon|di tre|ve som|vang mat|nua ca|du cong|ngay cong|gio cong|khau tru|tinh luong|bang luong|phieu luong|cham cong|check[- ]?in|check[- ]?out|khoa cong|pending|finalized|paid|sinh trac)\b/;
const RULE_QUESTION = /\b(?:la gi|nghia la gi|tinh (?:the nao|nhu the nao|sao|bang|theo)|xu ly (?:the nao|nhu the nao|sao)|lam tron|thi (?:bi|duoc|tinh)|bi (?:phat|tru|khau tru)|co duoc tinh|dieu kien|he so|toi thieu|muc phat|ai co quyen|co quyen phe duyet|phe duyet)\b/;
const LIVE_OR_PERSONAL = /\b(?:toi|minh|ca nhan|nv-?\d+|hom nay|hom qua|ngay mai|(?:tuan|thang) (?:nay|truoc|sau|toi|\d{1,2})|co bao nhieu (?:nguoi|nhan vien)|(?:xem|liet ke|kiem tra|tra cuu) (?:bang luong|phieu luong|bao cao|lich|so lieu|ho so)|da (?:check[- ]?in|check[- ]?out|di muon|di tre|lam|duoc duyet)|(?:thuc te|gan nhat|hien tai co)|(?:nhan vien|dieu|quy dinh|truong hop) do|roi sao|vua neu)\b/;
const MIXED_REQUEST = /\b(?:va|dong thoi|kem|sau do) (?:hay |cho |giup )?(?:xem|liet ke|kiem tra|tra cuu|bao cao|tong hop|cho biet|so sanh|doi chieu)\b/;
const EDIT_REQUEST = /^(?:(?:hay|vui long|ban) )*(?:them|xoa|sua|cap nhat|thay doi|viet|ban hanh)\b/;

export function isStandalonePolicyQuestion(normalized: string): boolean {
  const question = normalized.replace(/^(?:hay |lam on )?cho (?:toi|minh) (?:xem |biet )?/, '');
  const withoutPolicyFractions = question.replace(/\b(?:1\/2|2\/3|1\/3|3\/4)\s*(?:cong|ca|ngay|buoi|gio)\b/g, '');
  if (/^(?:con|vay|the thi)\b/.test(question) || EDIT_REQUEST.test(question) || LIVE_OR_PERSONAL.test(question) ||
    MIXED_REQUEST.test(question) || /\b(?:\d{4}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{4})?)\b/.test(withoutPolicyFractions)) {
    return false;
  }
  if (/\b(?:lam the nao de|cach (?:xem|mo|doi|sua)|huong dan (?:xem|su dung|cai dat))\b/.test(question)) {
    return false;
  }
  return POLICY.test(question) || (GROUNDED_TOPIC.test(question) && RULE_QUESTION.test(question));
}
