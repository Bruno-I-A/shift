import { afterEach, expect, it, vi } from 'vitest';
import { analisarAtendimento, type ContextoAtendimento } from '@/lib/ia-atendimento';
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('compartilha IA e RAG sem exigir confirmação e identifica corretamente cada canal',async()=>{
  vi.stubEnv('ANTHROPIC_API_KEY','teste');
  const fetch=vi.fn().mockImplementation(async()=>Response.json({stop_reason:'tool_use',content:[{
    type:'tool_use',name:'registrar_atendimento',input:{resposta:'A Shift desenvolve sites. Qual é o seu negócio?'},
  }]}));
  vi.stubGlobal('fetch',fetch);
  const contexto:ContextoAtendimento={nome:'Bruno',empresa:'Clínica do Dente',segmento:null,dor:null,prazo:null,resumo:'Quer um site.',ultimaResposta:'',canal:'instagram'};
  await analisarAtendimento('Vocês fazem sites?',contexto);
  const direct=JSON.parse(fetch.mock.calls[0][1].body);
  expect(direct.system[0].text).toContain('Você atende pela SHIFT no Instagram Direct.');
  // O canal muda; o produto vendido, não.
  expect(direct.system[0].text).toContain('agentes de IA para o WhatsApp de empresas');
  expect(direct.system[0].text).not.toContain('agentes de IA para o Instagram Direct');
  expect(direct.system[0].text).not.toContain('A pessoa já autorizou');
  expect(direct.system[0].text).toContain('Não peça confirmação de privacidade nem exija SIM');
  expect(direct.messages[0].content).toContain('Clínica do Dente');
  await analisarAtendimento('Vocês fazem sites?',{...contexto,canal:undefined});
  expect(JSON.parse(fetch.mock.calls[1][1].body).system[0].text).toContain('Você atende pela SHIFT no WhatsApp.');
  expect(JSON.parse(fetch.mock.calls[1][1].body).system[0].text).not.toContain('A pessoa já autorizou');
  expect(JSON.parse(fetch.mock.calls[1][1].body).system[0].text).toContain('Não peça confirmação de privacidade nem exija SIM');
});
