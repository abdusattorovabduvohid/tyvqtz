// Текст на кнопке «Принять». После ответа сервера кнопка ещё мгновение
// стоит зелёной: текст сменяется на «Вы приняли» и въезжает снизу,
// галочка прорисовывается, от кнопки расходится кольцо
// (globals.css, .btn-ok). Потом список обновляется и кнопку сменяет
// отметка о подписи.
export function SignLabel({ ok, idle, done }: { ok: boolean; idle: string; done: string }) {
  return ok ? (
    <span key="ok" className="btn-ok__label">
      {done}
    </span>
  ) : (
    <span key="idle">{idle}</span>
  );
}
