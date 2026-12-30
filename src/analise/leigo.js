// Explica cada erro sem termos técnicos: o que houve, o que fazer na próxima volta e como saber que deu certo.
import { PASSO } from './curvas.js';

const arredonda = (m) => Math.max(5, Math.round(m / 5) * 5);

/**
 * @param causa { codigo, metros? } de diagnosticar()
 * @param t { voce, referencia } resumo das duas passagens; @param c curva do mapa
 * @returns { oque, faca, sinal, curto }: `curto` é a versão falada no rádio
 */
export function explicar(causa, t, c) {
  const { voce: v, referencia: r } = t;
  const antes = (freada) => (freada == null ? null : c.ini * PASSO - freada);
  const minha = antes(v.freada), dela = antes(r.freada);
  // As placas de distância da pista só ajudam de 50 m para cima.
  const ponto = dela >= 40 ? ` O ponto certo fica a uns ${arredonda(dela)} m do começo da curva${dela <= 210 ? ': use as placas da beira da pista para se achar' : ''}.` : '';
  const onde = minha > 0 && dela > 0 ? ` Você começou a frear a ${arredonda(minha)} m da curva; o melhor ponto é a ${arredonda(dela)} m.` : '';
  switch (causa.codigo) {
    case 'fora': return {
      oque: 'O carro passou do limite do asfalto. Na grama ou na brita ele quase não freia nem acelera, e por isso o tempo vai embora.',
      faca: 'Na próxima volta, entre nesta curva mais devagar do que acha necessário. Só aumente a velocidade depois de passar por ela sem sair.',
      sinal: 'Você passa pela curva inteira com as quatro rodas no asfalto ou na zebra.', curto: 'Entre mais devagar aqui' };
    case 'recuperando': return {
      oque: 'Você ainda estava voltando da saída de pista da curva anterior. O tempo perdido aqui é consequência dela.',
      faca: 'Não mude nada nesta curva. Resolva a anterior e esta melhora junto.', sinal: 'Você chega aqui na velocidade de sempre.', curto: 'Foi consequência da saída de pista' };
    case 'box': case 'largada': case 'sc': case 'amarela': return {
      oque: `${causa.titulo}: ${causa.detalhe.charAt(0).toLowerCase()}${causa.detalhe.slice(1)} Não foi erro seu.`,
      faca: 'Nada a corrigir. Olhe uma volta normal para avaliar esta curva.', sinal: 'Nas voltas normais o tempo aqui volta ao de sempre.', curto: 'Nada a corrigir' };
    case 'freio-desnecessario': return {
      oque: 'Você pisou no freio numa curva que dá para fazer sem frear.',
      faca: 'Em vez de frear, só tire um pouco o pé do acelerador antes de virar.', sinal: 'O carro faz a curva sem abrir demais e sem você tocar no freio.', curto: 'Só tire um pouco o pé, sem frear' };
    case 'freou-cedo': return {
      oque: `Você freou antes da hora e andou devagar um pedaço em que ainda dava para acelerar.${onde}`,
      faca: `Freie um pouco mais tarde, uns 5 m por volta, sempre com a mesma força no pedal.${onde ? '' : ponto}`,
      sinal: 'Você ainda consegue passar perto da parte de dentro da curva. Se passar longe dela, exagerou.', curto: 'Freie um pouco mais tarde' };
    case 'freou-tarde': return {
      oque: `Você freou depois da hora. O carro chegou rápido demais, abriu a curva e demorou para voltar a acelerar.${onde}`,
      faca: `Freie um pouco antes.${onde ? '' : ponto} Parece mais lento, mas você sai da curva mais rápido.`, sinal: 'Você consegue acelerar logo que o carro aponta para a reta.', curto: 'Freie um pouco antes' };
    case 'freio-fraco': return {
      oque: `Você pisou no freio com pouca força: ${v.pressao}% do pedal. Assim o carro leva mais espaço para diminuir.`,
      faca: 'Pise forte logo no começo da freada e vá soltando aos poucos enquanto vira o volante.', sinal: 'A freada fica mais curta e o carro já chega devagar na curva.', curto: 'Pise mais forte no começo da freada' };
    case 'aliviou': return {
      oque: 'Você tirou o pé do acelerador numa curva que dá para fazer acelerando tudo.',
      faca: 'Comece aberto, do lado de fora da pista, e tire o pé cada vez menos, volta a volta.', sinal: 'O ponteiro de velocidade não cai no meio da curva.', curto: 'Tire menos o pé do acelerador' };
    case 'lento-apice': return {
      oque: `No meio da curva você estava a ${v.vMin} km/h, e dava para passar a cerca de ${r.vMin} km/h.`,
      faca: 'Solte o freio um pouquinho antes e deixe o carro correr para dentro da curva.', sinal: 'O carro entra mais solto e ainda passa perto da zebra de dentro.', curto: 'Solte o freio um pouco antes' };
    case 'entrou-rapido': return {
      oque: 'Você entrou rápido demais. O carro abriu a curva e saiu dela devagar.',
      faca: 'Entre mais devagar e espere um pouco mais para virar. Assim você endireita o volante e acelera antes.', sinal: 'Na saída, você acelera sem precisar tirar o pé de novo.', curto: 'Entre mais devagar e acelere antes' };
    case 'nao-acelerou': return {
      oque: 'Na saída desta curva dava para acelerar tudo, e você não chegou a pisar fundo.',
      faca: 'Endireite o volante mais cedo e pise até o fim do acelerador.', sinal: 'O acelerador chega a 100% antes da próxima curva.', curto: 'Endireite o volante e pise fundo na saída' };
    case 'acelerou-tarde': return {
      oque: 'Você demorou para voltar a acelerar tudo depois da curva. Essa demora custa tempo na reta inteira.',
      faca: 'Assim que o carro apontar para a saída, vá apertando o acelerador aos poucos até o fim.', sinal: 'Você chega à próxima reta mais rápido do que antes.', curto: 'Acelere mais cedo na saída' };
    case 'travou': return {
      oque: 'A roda da frente parou de girar na freada. Travada, ela não vira nem freia direito.',
      faca: 'Pise forte no começo e vá aliviando o freio conforme o carro perde velocidade.', sinal: 'Não sai fumaça do pneu e o carro obedece ao volante.', curto: 'Alivie o freio conforme o carro diminui' };
    case 'patinou': return {
      oque: 'Você acelerou de uma vez e as rodas de trás giraram em falso.',
      faca: 'Aperte o acelerador aos poucos na saída, ou use uma marcha mais alta.', sinal: 'O carro sai reto, sem a traseira escorregar.', curto: 'Acelere aos poucos na saída' };
    case 'inercia': return {
      oque: 'Por um trecho você não estava nem freando nem acelerando. É tempo parado.',
      faca: 'Freie um pouco mais tarde. Ao soltar o freio, já comece a encostar no acelerador.', sinal: 'Quase não há momento com os dois pés parados.', curto: 'Não fique sem pedal: freou, já acelere' };
    case 'marcha': return {
      oque: `Você usou a ${v.marcha}ª marcha, e aqui a ${r.marcha}ª dá mais força para sair.`,
      faca: `Reduza até a ${r.marcha}ª antes de virar.`, sinal: 'O carro responde na hora quando você acelera.', curto: `Use a ${r.marcha}ª marcha` };
    case 'saida-lenta': case 'fase-saida': return {
      oque: 'Você perdeu tempo na saída, na hora de voltar para a reta.',
      faca: 'Espere um pouco mais para virar, endireite o volante cedo e deixe o carro ir até a zebra de fora.', sinal: 'Você usa a pista toda na saída e acelera sem corrigir o volante.', curto: 'Use a pista toda na saída' };
    case 'fase-entrada': return {
      oque: 'Você perdeu tempo antes de virar, na aproximação da curva.', faca: `Acelere até mais perto da curva e então freie com decisão.${ponto}`,
      sinal: 'Você freia uma vez só, forte e curta.', curto: 'Acelere até mais perto da curva' };
    default: return {
      oque: 'Você passou pelo meio da curva mais devagar do que dava.', faca: 'Comece do lado de fora da pista, passe perto da zebra de dentro e termine do lado de fora de novo.',
      sinal: 'O volante vira menos e a curva parece mais aberta.', curto: 'Use a pista toda, de zebra a zebra' };
  }
}
