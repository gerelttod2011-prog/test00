# Нүүр танилтын туршилтын шалгах хуудас

Энэ шалгах хуудас нь `face-test.html`-ийн одоогийн browser-only prototype-д зориулагдсан. Бодит хүний нүүрний өгөгдөл ашиглахгүйгээр synthetic/test participant ашиглана.

## Browser smoke test

- [ ] HTTPS хаягаар нээгдэж байна.
- [ ] Эхний төлөвт камер асахгүй.
- [ ] Зөвшөөрлийн checkbox идэвхгүй үед Start дарахад камер асахгүй.
- [ ] Зөвшөөрөл тэмдэглээд камер асгахад browser permission prompt зөв гарна.
- [ ] Камер зөвшөөрөхгүй бол stream үлдэхгүй, Start дахин идэвхждэг.
- [ ] Нэг нүүр илэрвэл түр бүртгэл үүснэ.
- [ ] Нүүр байхгүй үед алдааны мессеж гарна.
- [ ] Нэг кадрт олон нүүр байвал бүртгэл/танилт хийхгүй.
- [ ] Бүртгэлгүй нүүр unknown гэж гарна.
- [ ] Stop хийхэд track бүр зогсож, video source салж, RAM дахь sample цэвэрлэгдэнэ.
- [ ] Refresh/pagehide хийхэд sample хадгалагдахгүй.
- [ ] Browser DevTools Network дээр camera frame, face descriptor сервер рүү илгээгдээгүйг шалгана.
- [ ] Нүүрний мэдээлэл localStorage/sessionStorage/IndexedDB/cookie-д хадгалагдаагүйг шалгана.

## Release blocker

- [ ] Browser-only match-аар нэвтрэх боломжгүй.
- [ ] Нүүр танилтын туршилтаас attendance хүснэгтэд ямар ч мөр нэмэгдэхгүй.
- [ ] Зөвшөөрлийн checkbox-ийг хууль ёсны, бүрэн consent record гэж тайлбарлахгүй.
- [ ] Liveness/PAD байхгүй тул бодит ажилтны нэвтрэлтэд ашиглахгүй.
- [ ] Main branch руу merge/deploy хийхгүй.

## Туршилтын тэмдэглэл

Туршилт бүрд browser/device, огноо, commit SHA, PASS/FAIL, алдааны тайлбарыг тэмдэглэнэ. Нүүрний зураг, видео, descriptor-г тайлан/логт хавсаргахгүй.
