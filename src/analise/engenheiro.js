// Engenheiro de corrida: transforma o estado do carro em recados curtos, cada um dito uma vez só.
import { RODAS } from '../constantes.js';
import { MODOS_ERS } from './energia.js';

const s1 = (ms) => (ms / 1000).toFixed(1).replace('.', ',');
const num = (x, casas = 1) => x.toFixed(casas).replace('.', ',');
const PECAS = [['asa', 'na asa dianteira'], ['asaT', 'na asa traseira'], ['assoalho', 'no assoalho'], ['difusor', 'no difusor'], ['lateral', 'na lateral']];
const DESGASTE = [[75, ' Risco de furo: pare logo.'], [65, ' O ritmo vai cair.'], [50, '']];
const QUENTE = 112; // °C na superfície
const DISPUTA_DURA = 700; // ms: a diferença para o vizinho oscila; carga, box e safety car não
const BANDEIRA_DURA = 1500; // ms: a que some antes disso não vira recado

export class Engenheiro {
  /** Anuncia o plano uma vez e depois só o que muda de verdade, com o motivo. */
  #mudancaDePlano(e) {
    const { tipo, motivo, paradas } = e.plano, p = paradas[0];
    const novo = { n: paradas.length, volta: p?.volta ?? null, nome: p?.nome ?? null, em: e.numVolta };
    const d = this.planoDito;
    // Safety car e pneu errado para a pista já têm alerta próprio, dito na hora.
    if (tipo === 'sc' || tipo === 'pneu') { this.planoDito = novo; return []; }
    const urgente = ['defesa', 'dano'].includes(tipo);
    if (d) {
      const mudou = d.n !== novo.n || d.nome !== novo.nome || Math.abs(d.volta - novo.volta) >= (urgente ? 1 : 2);
      if (!mudou || (!urgente && e.numVolta - d.em < 2)) return [];
    }
    this.planoDito = novo;
    const volta = p && !p.clima && e.plano.retorno ? ` ${e.plano.retorno}` : '';
    const oque = !p ? 'vá até o fim sem parar' : `pare ${p.volta === e.numVolta ? 'nesta volta' : `na volta ${p.volta}`} e coloque ${p.nome.toLowerCase()}`;
    return [{ nivel: d && urgente ? 'alto' : 'info', tema: 'estrategia', texto: `${d ? 'Mudança de plano' : 'Plano'}: ${oque}.${motivo ? ` Motivo: ${motivo}.` : d ? ' Recalculei com o ritmo e o desgaste de agora.' : ''}${volta}` }];
  }

  /** Só fala da bandeira que dura, e só anuncia a verde se a amarela foi dita. */
  #bandeiras(e, dizer) {
    if (this.band.cor !== e.bandeira) this.band = { cor: e.bandeira, desde: e.agora };
    if (e.agora - this.band.desde < BANDEIRA_DURA) return [];
    if (e.bandeira === 2) dizer(`azul-${e.numVolta}`, 'avisos', 'Bandeira azul: deixe o carro de trás passar.', 'alto');
    if (e.bandeira === 3 && !this.amarela) {
      this.amarela = true;
      return [{ nivel: 'alto', tema: 'avisos', texto: 'Bandeira amarela: não ultrapasse.' }];
    }
    // Atrás do safety car a pista não está liberada, mesmo sem amarela no trecho.
    if (this.amarela && (e.bandeira === 0 || e.bandeira === 1) && !e.sc) {
      this.amarela = false;
      return [{ nivel: 'alto', tema: 'avisos', texto: 'Bandeira verde: pista liberada.' }];
    }
    return [];
  }

  /** Modo de bateria: fala assim que a recomendação muda, e só se você já não estiver nele. */
  #modoDaBateria(e) {
    const g = e.guia;
    if (this.guiaVisto.estado !== g.estado) this.guiaVisto = { estado: g.estado, desde: e.agora };
    if (this.guiaDito === g.estado) return [];
    const disputa = g.estado === 'ataque' || g.estado === 'defesa';
    if ((disputa || g.estado === 'normal') && e.agora - this.guiaVisto.desde < DISPUTA_DURA) return [];
    if (disputa && this.modoDito[g.estado] === e.numVolta) return []; // a mesma disputa, no máximo uma vez por volta
    const antes = this.guiaDito;
    this.guiaDito = g.estado;
    if (!disputa && g.atual === g.modo) return [];
    if (g.estado === 'normal' && !antes) return [];
    this.modoDito[g.estado] = e.numVolta;
    return [{ nivel: 'info', tema: 'energia', texto: g.texto }];
  }

  constructor() { this.ant = null; this.ditos = new Set(); this.quente = [null, null]; this.gaps = {}; }

  /**
   * @param e retrato do momento (ver Servico.radio)
   * @returns recados novos: [{ nivel: 'alto' | 'info', tema, texto }]; os temas são os que o painel deixa desligar
   */
  avaliar(e) {
    if (e.agora === undefined) e = { ...e, agora: this.relogio = (this.relogio ?? 0) + 1000 }; // sem relógio, uma chamada por segundo
    const a = this.ant;
    // Sessão nova, ou app aberto no meio dela: só toma nota do que já aconteceu.
    if (!a || a.id !== e.id || e.numVolta < a.numVolta) {
      this.ditos.clear(); this.quente = [null, null]; this.gaps = {}; this.faixaComb = this.posDita = this.planoDito = undefined;
      this.saidas = {}; this.guiaVisto = { estado: 'normal', desde: e.agora }; this.guiaDito = null; this.modoDito = {};
      this.band = { cor: e.bandeira, desde: e.agora }; this.amarela = false;
      for (const [lim] of DESGASTE) if (e.desgaste >= lim) this.ditos.add(`desgaste-${lim}`);
      this.danos = { ...e.danos };
      this.ant = e;
      return [];
    }
    // Voltou no tempo: o que foi desfeito pode acontecer de novo, e o que continua valendo não é novidade.
    if (e.retornos !== a.retornos) {
      for (const k of this.ditos) if (/^(aviso|pena|dt|sg|anulada|box|desgaste|temp)-/.test(k)) this.ditos.delete(k);
      for (const [lim] of DESGASTE) if (e.desgaste >= lim) this.ditos.add(`desgaste-${lim}`);
      // O dano que continua no carro e ainda não foi dito segue sendo novidade; o que foi desfeito pode voltar.
      this.danos = Object.fromEntries(PECAS.map(([p]) => [p, Math.min(this.danos?.[p] ?? 0, e.danos?.[p] ?? 0)]));
      this.quente = [null, null]; this.gaps = {}; this.guiaVisto = { estado: this.guiaVisto.estado, desde: e.agora };
      this.band = { cor: e.bandeira, desde: e.agora }; this.amarela &&= e.bandeira === 3;
      this.ant = e;
      return [];
    }
    const saida = [];
    const dizer = (chave, tema, texto, nivel = 'info') => { if (!this.ditos.has(chave)) { this.ditos.add(chave); saida.push({ nivel, tema, texto }); } };

    if (e.avisos > a.avisos) dizer(`aviso-${e.avisos}`, 'avisos', `Aviso de limite de pista número ${e.avisos}.${e.avisos % 3 === 0 ? ' O próximo vira punição.' : ''}`, e.avisos % 3 === 0 ? 'alto' : 'info');
    if (e.penalidades > a.penalidades) dizer(`pena-${e.penalidades}`, 'avisos', `Punição de ${e.penalidades - a.penalidades} segundos. Total: ${e.penalidades} segundos.`, 'alto');
    if (e.driveThrough > a.driveThrough) dizer(`dt-${e.driveThrough}`, 'avisos', 'Punição: passagem pelo box a cumprir.', 'alto');
    if (e.stopGo > a.stopGo) dizer(`sg-${e.stopGo}`, 'avisos', 'Punição: parada de 10 segundos a cumprir.', 'alto');
    if (!e.corrida && e.invalida && !a.invalida && e.numVolta === a.numVolta) dizer(`anulada-${e.numVolta}`, 'avisos', 'Volta anulada.');
    saida.push(...this.#bandeiras(e, dizer));
    if (e.saidaPista && e.saidaPista.n !== a.saidaPista?.n) {
      const { curva } = e.saidaPista;
      const vezes = curva ? (this.saidas[curva] = (this.saidas[curva] ?? 0) + 1) : 1;
      saida.push({ nivel: 'info', tema: 'avisos', texto: `Você saiu da pista${curva ? `: ${curva}` : ''}. ${vezes > 1 ? `É a ${vezes}ª vez aqui: entre mais devagar.` : 'Calma na próxima curva, os pneus estão sujos.'}` });
    }

    for (const [peca, onde] of PECAS) {
      const x = e.danos?.[peca] ?? 0;
      if (this.danos?.[peca] >= 10 && x < 5) {
        this.danos = { ...this.danos, [peca]: x };
        if (peca === 'asa') saida.push({ nivel: 'info', tema: 'pneus', texto: 'Asa dianteira nova: o carro voltou ao normal.' });
      }
      if (x >= 10 && x - (this.danos?.[peca] ?? 0) >= 10) {
        this.danos = { ...this.danos, [peca]: x };
        const extra = peca !== 'asa' ? ' Perde pressão aerodinâmica.' : x >= 40 ? ' O carro vai sair de frente: freie antes. Vale trocar a asa na parada.' : ' O carro vai sair mais de frente.';
        saida.push({ nivel: x >= 40 ? 'alto' : 'info', tema: 'pneus', texto: `Dano ${onde}: ${Math.round(x)}%.${extra}` });
      }
    }
    for (const [lim, extra] of DESGASTE) {
      if (e.desgaste >= lim && !this.ditos.has(`desgaste-${lim}`)) {
        for (const [menor] of DESGASTE) if (menor <= lim) this.ditos.add(`desgaste-${menor}`);
        saida.push({ nivel: lim >= 75 ? 'alto' : 'info', tema: 'pneus', texto: `Pneu ${RODAS[e.rodaGasta]} com ${Math.round(e.desgaste)}% de desgaste.${extra}` });
        break;
      }
    }
    if (e.desgaste < a.desgaste - 20) for (const [lim] of DESGASTE) this.ditos.delete(`desgaste-${lim}`); // pneu novo

    // Superaquecimento só conta se durar: uma freada forte esquenta a superfície por um instante.
    if (e.tempSup) {
      const eixos = [[(e.tempSup[2] + e.tempSup[3]) / 2, 'dianteiros'], [(e.tempSup[0] + e.tempSup[1]) / 2, 'traseiros']];
      eixos.forEach(([t, nome], i) => {
        this.quente[i] = t > QUENTE ? this.quente[i] ?? e.agora : null;
        if (this.quente[i] !== null && e.agora - this.quente[i] >= 7000) dizer(`temp-${nome}-${Math.floor(e.numVolta / 3)}`, 'pneus', `Pneus ${nome} superaquecendo, ${Math.round(t)} graus. Alivie nas curvas ${i ? 'de saída lenta' : 'rápidas'} por uma volta.`);
      });
    }

    if (e.paradas > a.paradas) this.planoDito = undefined;
    if (e.plano) saida.push(...this.#mudancaDePlano(e));
    const parada = e.plano?.paradas[0];
    // A parada por causa da chuva espera a chuva: antes disso é só previsão.
    if (parada && !parada.clima && parada.volta === e.numVolta && e.distancia > e.comprimento * 0.6 && !saida.some((m) => /pare nesta volta/.test(m.texto))) {
      dizer(`box-${e.numVolta}`, 'estrategia', `Box nesta volta: coloque ${parada.nome.toLowerCase()}.${e.plano.motivo ? ` Motivo: ${e.plano.motivo}.` : ''}${e.plano.retorno ? ` ${e.plano.retorno}` : ''}`, 'alto');
    }
    if (e.plano && !parada && e.plano.desgasteFim >= 72 && e.totalVoltas - e.numVolta >= 2) {
      dizer(`poupar-${e.paradas}`, 'pneus', `Este pneu deve terminar com cerca de ${e.plano.desgasteFim}% de desgaste. Poupe: saia das curvas com o acelerador mais suave e evite travar as rodas.`);
    }
    if (e.guia?.texto) saida.push(...this.#modoDaBateria(e));
    if (e.corrida && e.carros && a.carros) saida.push(...this.#rivais(e, a));
    saida.push(...this.#clima(e, a));
    if (e.corrida && e.numVolta > a.numVolta) { saida.push(...this.#viradaDeVolta(e)); this.#pneusDosVizinhos(e, dizer); }
    this.ant = e;
    return saida;
  }

/** Boxes, pneus novos e punições de quem está perto de você na pista. */
  #rivais(e, a) {
    const saida = [];
    const antes = new Map(a.carros.map((c) => [c.i, c]));
    const eu = e.carros.find((c) => c.eu);
    if (!eu) return saida;
    for (const c of e.carros) {
      const x = antes.get(c.i);
      if (c.eu || !x) continue;
      const dist = x.pos - eu.pos; // a posição de antes: dentro do box ele já caiu
      const perto = Math.abs(dist) <= 2;
      if (c.noBox && !x.noBox && perto) {
        (this.parou ??= new Set()).add(c.i);
        const vizinho = Math.abs(dist) === 1 && Math.abs(x.gap) < 5000;
        saida.push(dist < 0 ? { nivel: 'info', tema: 'rivais', texto: `${c.nome}, à sua frente, entrou no box.${vizinho ? ' Pista livre: force agora.' : ''}` }
          : { nivel: vizinho ? 'alto' : 'info', tema: 'rivais', texto: `${c.nome}, atrás de você, entrou no box.${vizinho ? ' Ele pode tentar o undercut.' : ''}` });
      }
      if (!c.noBox && x.noBox && this.parou?.delete(c.i) && c.nomePneu) saida.push({ nivel: 'info', tema: 'rivais', texto: `${c.nome} voltou em P${c.pos} de ${c.nomePneu.toLowerCase()}.` });
      if (c.pena > x.pena && Math.abs(dist) <= 3) {
        saida.push({ nivel: 'info', tema: 'rivais', texto: `${c.nome} recebeu ${c.pena - x.pena} segundos de punição.${dist < 0 ? ` Basta terminar a menos de ${c.pena} segundos dele.` : ''}` });
      }
      if (c.fora && !x.fora && Math.abs(dist) <= 3) saida.push({ nivel: 'info', tema: 'rivais', texto: `${c.nome} abandonou.` });
    }
    return saida;
  }

  #clima(e, a) {
    const saida = [];
    if (e.chovendo !== a.chovendo) saida.push({ nivel: 'alto', tema: 'clima', texto: e.chovendo ? 'Começou a chover. Cuidado nas freadas e nas zebras.' : 'Parou de chover. A pista vai secar aos poucos.' });
    const p = e.mudancaClima;
    if (p && p.minutos <= 15) {
      const faixa = p.minutos <= 5 ? 5 : 15;
      const chave = `clima-${p.clima >= 3}-${faixa}-${Math.floor(e.numVolta / 10)}`;
      if (!this.ditos.has(chave)) {
        this.ditos.add(chave);
        const quando = `em cerca de ${p.minutos} minutos${e.corrida && p.volta ? `, volta ${p.volta}` : ''}`;
        saida.push({ nivel: 'info', tema: 'clima', texto: p.clima >= 3 ? `Previsão de chuva ${quando}. Chance de ${p.chuva}%.` : `A chuva deve parar ${quando}.` });
      }
    }
    return saida;
  }

  /** Pneus dos vizinhos: só quando a diferença de idade muda o que fazer. */
  #pneusDosVizinhos(e, dizer) {
    const eu = e.carros?.find((c) => c.eu);
    if (eu) for (const [d, onde] of [[-1, 'à frente'], [1, 'atrás']]) {
      const c = e.carros.find((x) => x.pos === eu.pos + d);
      if (!c?.nomePneu || c.idade === null || eu.idade === null || Math.abs(c.gap) > 5000) continue;
      const dif = c.idade - eu.idade;
      if (Math.abs(dif) >= 5) dizer(`pneu-${c.i}-${c.paradas}-${eu.paradas}`, 'rivais', `${c.nome} ${onde} está de ${c.nomePneu.toLowerCase()} com ${c.idade} voltas, ${Math.abs(dif)} ${dif > 0 ? 'a mais' : 'a menos'} que o seu.`);
    }
  }

  #viradaDeVolta(e) {
    const saida = [];
    const restantes = e.totalVoltas ? e.totalVoltas - e.numVolta + 1 : null;
    const partes = [`P${e.posicao}.`];
    const vizinho = (lado, gap, nome, perto, longe) => {
      if (!gap || gap > 15000) { delete this.gaps[lado]; return; }
      let texto = `${nome ?? 'Carro'} ${lado === 'frente' ? 'à frente' : 'atrás'} a ${s1(gap)} segundos`;
      const antes = this.gaps[lado];
      if (antes?.nome === nome && Math.abs(antes.gap - gap) >= 150) texto += gap < antes.gap ? `, ${perto} ${s1(antes.gap - gap)}` : `, ${longe} ${s1(gap - antes.gap)}`;
      this.gaps[lado] = { nome, gap };
      partes.push(`${texto}.${gap < 1000 ? (lado === 'frente' ? ' Está na zona de ataque.' : ' Defenda.') : ''}`);
    };
    vizinho('frente', e.gapFrente, e.nomeFrente, 'você tirou', 'ele abriu');
    vizinho('tras', e.gapTras, e.nomeTras, 'ele tirou', 'você abriu');
    if (restantes === 1) partes.push('Última volta.');
    else if (restantes === 3 || restantes === 5) partes.push(`Faltam ${restantes} voltas.`);
    // Sozinho na pista e sem mudar de posição: não há o que dizer.
    if (partes.length > 1 || e.posicao !== this.posDita) {
      // Rotina: nada muda para o piloto. O painel pode espaçar esses recados.
      const rotina = ![1, 3, 5].includes(restantes) && !(e.gapFrente > 0 && e.gapFrente < 1000) && !(e.gapTras > 0 && e.gapTras < 1000);
      saida.push({ nivel: 'info', tema: 'posicao', texto: partes.join(' '), rotina });
    }
    this.posDita = e.posicao;

    // Combustível: o jogo informa quantas voltas sobram (ou faltam) além do fim da corrida.
    const c = e.combVoltas;
    if (c != null && restantes > 1 && e.numVolta >= 3) {
      const faixa = Math.round(c * 2); // meia volta
      if (c < -0.15 && faixa !== this.faixaComb) {
        const kg = e.consumo ? ` Economize ${num((-c * e.consumo) / restantes, 2)} quilos por volta:` : '';
        saida.push({ nivel: 'alto', tema: 'combustivel', texto: `Combustível: falta para ${num(-c)} volta.${kg} solte o acelerador um pouco antes das freadas fortes.` });
        this.faixaComb = faixa;
      } else if (c > 0.6 && !(this.faixaComb > 0)) {
        saida.push({ nivel: 'info', tema: 'combustivel', texto: `Combustível sobrando para ${num(c)} volta além do fim. Pode atacar sem economizar.` });
        this.faixaComb = faixa;
      } else if (c >= -0.15 && this.faixaComb < 0) {
        saida.push({ nivel: 'info', tema: 'combustivel', texto: 'Combustível de volta ao alvo. Pode parar de economizar.' });
        this.faixaComb = 0;
      }
    }
    return saida;
  }
}

/** Ordem das "Ações UDP" que o jogo deixa ligar a botões do volante. */
export const RELATORIOS = ['geral', 'frente', 'tras', 'estrategia', 'clima', 'energia'];

/**
 * Resposta a um pedido do piloto. Sempre devolve ao menos uma frase.
 * @param d { tabela, estrategia, clima, energia, combVoltas, corrida, numVolta, totalVoltas }
 */
export function relatorio(tipo, d) {
  const eu = d.tabela.find((c) => c.eu);
  const min = (ms) => `${Math.floor(ms / 60000)} e ${((ms % 60000) / 1000).toFixed(1).replace('.', ',')}`;
  const carro = (c, onde) => {
    const f = [`${c.nome}, P${c.pos}, ${Math.abs(c.voltasDif) >= 2 ? 'fora da sua volta' : `${s1(Math.abs(c.gap))} segundos ${onde}`}.`];
    if (c.nomePneu) f.push(`Pneu ${c.nomePneu.toLowerCase()} com ${c.idade} ${c.idade === 1 ? 'volta' : 'voltas'}${c.desgaste ? `, ${c.desgaste}% gasto` : ''}. ${c.paradas ? `${c.paradas} ${c.paradas === 1 ? 'parada' : 'paradas'}.` : 'Ainda não parou.'}`);
    if (c.ritmo && eu?.ritmo) { const x = c.ritmo - eu.ritmo; f.push(Math.abs(x) < 100 ? 'Mesmo ritmo que o seu.' : `Anda ${s1(Math.abs(x))} segundos por volta mais ${x > 0 ? 'lento' : 'rápido'} que você.`); }
    if (c.bateria !== null && c.bateria > 0) f.push(`Bateria em ${c.bateria}%.`);
    if (c.pena) f.push(`Tem ${c.pena} segundos de punição.`);
    return f;
  };
  const vizinho = (dif) => eu && d.tabela.find((c) => c.pos === eu.pos + dif && !c.fora);
  switch (tipo) {
    case 'frente': { const c = vizinho(-1); return c ? carro(c, 'à sua frente') : ['Não há ninguém à sua frente.']; }
    case 'tras': { const c = vizinho(1); return c ? carro(c, 'atrás de você') : ['Não há ninguém atrás de você.']; }
    case 'estrategia': {
      const e = d.estrategia, p = e?.planos?.[0];
      if (!d.corrida || !p) return ['A estratégia só vale durante a corrida.'];
      if (!p.paradas.length) return ['O melhor é ir até o fim sem parar.'];
      const f = [`Pare na volta ${p.paradas[0].volta} e coloque ${p.paradas[0].nome.toLowerCase()}.`];
      if (p.motivo) f.push(`Motivo: ${p.motivo}.`);
      if (e.janela && e.janela.de !== e.janela.ate) f.push(`A janela vai da volta ${e.janela.de} à ${e.janela.ate}.`);
      if (e.retorno) f.push(e.retorno.frase);
      if (e.undercut?.[0]) f.push(e.undercut[0].texto);
      return f;
    }
    case 'clima': {
      const c = d.clima;
      const f = [`${c.agora}. Pista a ${c.tempPista} graus.`];
      f.push(c.cenarios[0] ? `${c.cenarios[0].titulo}. ${c.cenarios[0].texto}` : c.linha.length ? 'Sem mudança prevista.' : c.motivoVazio);
      return f;
    }
    case 'energia': {
      const e = d.energia;
      if (!eu || eu.bateria === null) return ['Sem dados da bateria.'];
      const f = /Bateria em/.test(d.guia?.texto) ? [] : [`Bateria em ${eu.bateria}%.`];
      if (d.guia?.texto) f.push(d.guia.texto, `Você está no modo ${MODOS_ERS[d.guia.atual] ?? 'desconhecido'}.`);
      if (d.guia?.automatico) f.push('O jogo está gerenciando sozinho.');
      else if (e?.retas.length) {
        const usar = e.retas.filter((r) => r.nivel !== 'guardar').slice(0, 2).map((r) => r.depois);
        if (usar.length) f.push(`Gaste até ${s1(e.orcamento * 1000)} megajoules por volta, depois da ${usar.join(' e da ')}.`);
      } else f.push('O plano aparece depois de uma volta completa.');
      return f;
    }
    default: {
      if (!eu) return ['Ainda não tenho dados da pista.'];
      const f = [d.corrida ? `P${eu.pos}, volta ${d.numVolta}${d.totalVoltas ? ` de ${d.totalVoltas}` : ''}.` : `P${eu.pos} na sessão.${eu.melhor ? ` Sua melhor é ${min(eu.melhor)}.` : ''}`];
      if (d.corrida) for (const [dif, onde] of [[-1, 'à frente'], [1, 'atrás']]) { const c = vizinho(dif); if (c) f.push(`${c.nome} ${onde} a ${s1(Math.abs(c.gap))} segundos.`); }
      else { const lider = d.tabela.filter((c) => !c.eu && c.melhor).sort((a, b) => a.melhor - b.melhor)[0]; if (lider) f.push(`O mais rápido dos outros é ${lider.nome}, ${min(lider.melhor)}.`); }
      if (eu.nomePneu) f.push(`Seu pneu: ${eu.nomePneu.toLowerCase()} com ${eu.idade} ${eu.idade === 1 ? 'volta' : 'voltas'}${eu.desgaste ? `, ${eu.desgaste}% gasto` : ''}.`);
      if (d.combVoltas != null && d.corrida) f.push(`Combustível: ${d.combVoltas >= 0 ? 'sobra' : 'falta'} para ${num(Math.abs(d.combVoltas))} volta.`);
      return f;
    }
  }
}
