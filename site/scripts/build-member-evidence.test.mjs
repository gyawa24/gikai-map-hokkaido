import assert from "node:assert/strict";
import test from "node:test";
import { collectEvidence } from "./build-member-evidence.mjs";

const town = { active:true, slug:"test", council_name:"試験町議会", system:"dnp", tenant_id:1, council_term_end:"2027-04-30" };
const member = { seat_number:4, name:"山田 太郎" };
const row = { council_id:22, file:"22.json", name:"令和7年第3回定例会", year:"2025", start_date:"2025-09-05", end_date:"2025-09-09" };
const text = "通告に従い、地域公共交通の利用状況と今後の方針について伺います。";
const question = (title="３番（山田太郎議員）") => ({ minute_id:4, minute_type:"◆質問", title, text:"◆" + title + "　" + text });
function evidence(minutes, city=town, roster=[member], days=[5]) {
  return collectEvidence(city, roster, [row], () => ({ ...row, schedules:days.map(n =>
    ({ name:"09月0" + n + "日－01号", schedule_id:n, minutes })) }));
}

test("現職の議席が変わっても氏名で照合し、同日の重複を除き直近3日分を原文へつなぐ", () => {
  const [result] = evidence([question(), {...question(),minute_id:6}], town, [member], [5,8,7,9,6,4]);
  assert.equal(result.seat_number, 4);
  assert.deepEqual(result.records.map(r=>r.date), ["2025-09-09","2025-09-08","2025-09-07"]);
  assert.equal(result.records[0].recordPath,"/test/minutes/22/records/4#minute-9-4");
  assert.equal(result.records[0].text, text);
});

test("名簿・同姓・氏名違い・議長・答弁・本文と不一致の見出しを採用しない", () => {
  assert.deepEqual(evidence([
    question("４番山田議員"), question("４番（山田次郎君）"),
    {...question(),minute_type:"出席議員"}, {...question(),minute_type:"○議長"},
    {...question(),minute_type:"◎答弁"}, {...question(),text:question("４番（山田次郎君）").text}
  ]), []);
  for (const other of [{ name:"山田太郎", seat_number:2 }, { name:"山田次郎", seat_number:4 }]) {
    assert.deepEqual(evidence([question()],town,[member,other]), []);
  }
});

test("姓だけの見出しは直前の議題でのフルネームと議長の指名・番号が一致するときだけ復元", () => {
  const agenda = { minute_type:"△議題", title:"山田太郎議員の一般質問" };
  const chair = { minute_type:"○議長", title:"議長", text:"○議長　次に移ります。３番、山田議員。" };
  const item = question("３番山田議員");
  assert.equal(evidence([agenda,chair,item]).length,1);
  assert.deepEqual(evidence([agenda,{...chair,text:"○議長　次に移ります。２番、山田議員。"},item]),[]);
  assert.deepEqual(evidence([chair,item]),[]);
});

test("非公開・閲覧制限・任期外・会議期間外では掲載しない", () => {
  for (const props of [{active:false}, {minutes_access:"restricted"}, {minutes_status:"unavailable"},
    {council_term_end:"2029-09-05"}, {council_term_end:"2025-09-04"}, {council_term_end:null}]) {
    assert.deepEqual(evidence([question()], {...town,...props}), []);
  }
  assert.deepEqual(evidence([question()],town,[member],[4]),[]);
});

const pdf = { ...town,system:"pdf_inhouse" };
const url = "https://www.town.test.hokkaido.jp/202509.pdf";
const header = "試験町議会会議録\n令和７年９月５日（金曜日）\n";
const attendance = "〇出席議員（２人）\n３番 山 田 太 郎 ４番 山 田 次 郎\n○欠席議員 なし\n";
const turn = "●議長\n３番、山田議員。山田議員。\n（３番 登壇）\n●３番\n" + text + "\n●議長\n次の議案に移ります。";
const fromPdf = (body, source_url=url) => evidence([{minute_type:"本会議",source_url,text:body}],pdf);

test("番号だけのPDFは当日の出席者と議長指名と登壇番号を照合し次の発言を含めない", () => {
  const [person] = fromPdf(header + attendance + turn);
  assert.equal(person.member_name,member.name);
  assert.equal(person.records[0].text,text);
  assert.equal(person.records[0].url,url);
  for (const body of [attendance, turn, attendance.replace("２人","３人") + turn, attendance + turn.replace("３番、","４番、"),
    attendance + turn.replace("３番 登壇","２番 登壇"), attendance + turn.replace("●３番","●４番"),
    attendance + "令和７年９月６日（土曜日）\n" + turn]) assert.deepEqual(fromPdf(header + body),[]);
});

test("PDFは日付・自治体・出典を照合し、段組みで他の発言が混ざる行を採用しない", () => {
  const body = header + "〇３番（山田太郎君） " + text;
  assert.equal(fromPdf(body).length,1);
  assert.deepEqual(fromPdf(body.replace("試験町","別町")),[]);
  assert.deepEqual(fromPdf(body.replace("金曜日","土曜日")),[]);
  assert.deepEqual(fromPdf(body + " 他列の文字です。"),[]);
  assert.deepEqual(fromPdf(body,"https://www.town.test.hokkaido.jp.invalid/doc.pdf"),[]);
});

test("自治体と会議録の識別子が違う場合は明示された原典を使う", () => {
  const minutes_official_url = "https://ssp.kaigiroku.net/tenant/other/pg/index.html";
  assert.equal(evidence([question()],{...town,minutes_official_url})[0].records[0].url,minutes_official_url);
  assert.deepEqual(evidence([question()],{...town,minutes_official_url:"javascript:void(0)"}),[]);
});

test("本文のみの公開証跡からは議員の発言を自動生成しない", () => {
  const only = { ...row, body_source: {format:"council-record.v2"} };
  assert.deepEqual(collectEvidence(town,[member],[only],()=>assert.fail("本文を使用")),[]);
});
