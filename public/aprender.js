// Conteúdo da aba "Como melhorar": a curva desenhada, os passos e as palavras do automobilismo.
export const PASSOS_CURVA = [
  ['freada', 'Freada', 'Ainda na reta, com o volante reto e o carro do lado de fora da pista. Pise forte de uma vez.'],
  ['entrada', 'Entrada', 'Comece a virar e vá soltando o freio aos poucos. Freio e volante juntos no máximo fazem o carro escorregar.'],
  ['apice', 'Ápice (meio)', 'É o ponto em que o carro passa mais perto da parte de dentro da curva. Aqui a velocidade é a menor.'],
  ['saida', 'Saída', 'Endireite o volante, aperte o acelerador aos poucos e deixe o carro ir para o lado de fora da pista.'],
];

/** Uma curva vista de cima, com o caminho ideal e os quatro passos numerados. */
export function desenhoCurva() {
  const passo = (n, x, y, id) => `<g class="passo ${id}"><circle cx="${x}" cy="${y}" r="15"/><text x="${x}" y="${y + 5.5}" text-anchor="middle">${n}</text></g>`;
  const pista = 'M110 340V190A110 110 0 0 1 220 80H520';
  return `<svg class="curva-desenho" viewBox="30 10 490 330" role="img" aria-label="Curva vista de cima: freada no lado de fora, entrada, ápice junto à parte de dentro e saída abrindo para o lado de fora">
    <path d="${pista}" class="borda"/><path d="${pista}" class="asfalto"/>
    <path d="M155 214V190A65 65 0 0 1 220 125H244" class="zebra-curva"/>
    <path d="M78 340V240" class="traco freada"/><path d="M78 240C78 185 132 172 167 137" class="traco entrada"/>
    <path d="M167 137C202 102 250 50 340 50H500" class="traco saida"/><path d="M490 40l14 10-14 10" class="traco saida"/>
    ${passo(1, 78, 290, 'freada')}${passo(2, 88, 196, 'entrada')}${passo(3, 167, 137, 'apice')}${passo(4, 300, 53, 'saida')}
    <text x="236" y="172" class="rotulo-desenho">lado de dentro</text><text x="400" y="26" class="rotulo-desenho" text-anchor="middle">lado de fora</text></svg>`;
}

export const PALAVRAS = [
  ['Zebra', 'A faixa pintada na borda da pista. Pode passar por cima; o que não pode é ir além dela com as quatro rodas.'],
  ['Referência', 'A volta com que o app compara a sua: a sua melhor, a de um rival ou a soma dos seus melhores trechos.'],
  ['Travar a roda', 'A roda da frente para de girar porque você freou demais. O carro segue reto. Alivie um pouco o freio.'],
  ['Patinar', 'As rodas de trás giram em falso porque você acelerou demais. Aperte o acelerador aos poucos.'],
  ['Sair de frente', 'Você vira o volante e o carro quase não vira. Costuma ser velocidade demais na entrada.'],
  ['Sair de traseira', 'A parte de trás do carro escorrega. Costuma ser acelerador demais na saída.'],
  ['Tirar o pé', 'Soltar um pouco o acelerador, sem frear.'],
  ['Volta limpa', 'Volta completa, sem box, sem safety car e sem ser anulada. Só ela entra nas contas.'],
  ['Undercut', 'Parar antes do rival para andar rápido com pneu novo e passar na frente quando ele parar.'],
  ['Bateria (ERS)', 'Potência extra que o carro guarda ao frear e gasta nas retas.'],
];
