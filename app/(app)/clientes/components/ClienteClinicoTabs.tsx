/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  AlertTriangle,
  RefreshCw,
  ChevronDown,
  ClipboardList,
  Download,
  FileText,
  ImageIcon,
  Loader2,
  Maximize2,
  Pencil,
  Plus,
  Stethoscope,
  Trash2,
  Wallet,
  X,
} from "lucide-react";

import {
  criarDocumentoCliente,
  criarEvolucaoCliente,
  criarProcedimentoCliente,
  editarEvolucaoCliente,
  excluirRegistroClinico,
} from "@/actions/cliente-clinico.actions";
import {
  ajustarSessaoPacote,
  cancelarPacoteCliente,
  criarPacoteCliente,
  editarPacoteCliente,
  excluirPacoteCliente,
  registrarPagamentoPacote,
} from "@/actions/pacote.actions";
import PacoteProcedimentoCampos from "./PacoteProcedimentoCampos";
import RegistrarEvolucaoPendenteModal from "@/components/atendimento/RegistrarEvolucaoPendenteModal";
import { Button } from "@/components/ui/button";
import AnamneseMobileForm from "./AnamneseMobileForm";
import { ClienteFotoUploadForm } from "./ClienteFotoUploadForm";
import { formatarData, formatarMoeda } from "@/lib/format";
import type {
  ClienteClinicoData,
  ClienteEvolucaoData,
  ClienteFotoData,
} from "../types";
import { fichaDoProcedimento } from "@/lib/ficha-anamnese";

type AbaClinica =
  | "anamnese"
  | "fotos"
  | "evolucao"
  | "procedimentos"
  | "pacotes"
  | "documentos";

type Props = {
  data: ClienteClinicoData;
  initialTab?: AbaClinica;
};

const ALIASES_ANAMNESE: Record<string, string> = {
  botox: "Toxina Botulínica",
  preenchimento: "Preenchimento com Ácido Hialurônico",
  "design sobrancelhas": "Design de Sobrancelhas",
  "design de sobrancelhas": "Design de Sobrancelhas",
  auricoloterapia: "Auriculoterapia",
  "ultrasom microfocado": "Ultrassom microfocado",
  "ultrasom facial ou corporal": "Ultrassom facial ou corporal",
};

function nomeCanonicoAnamnese(nome: string | null | undefined) {
  if (!nome) return "";
  return ALIASES_ANAMNESE[nome.trim().toLocaleLowerCase("pt-BR")] ?? nome;
}

const procedimentosAnamnesePadrao = [
  "Avaliação",
  "Limpeza de pele",
  "Peeling",
  "Microagulhamento",
  "Botox",
  "Preenchimento",
  "Bioestimulador",
  "Cílios fio a fio",
  "Manutenção de cílios",
  "Design de sobrancelhas",
  "Outro",
];

const abas: { id: AbaClinica; label: string; icon: LucideIcon }[] = [
  { id: "anamnese", label: "Anamnese", icon: ClipboardList },
  { id: "fotos", label: "Fotos", icon: ImageIcon },
  { id: "evolucao", label: "Evolução", icon: Activity },
  { id: "procedimentos", label: "Procedimentos", icon: Stethoscope },
  { id: "pacotes", label: "Pacotes", icon: Wallet },
  { id: "documentos", label: "Documentos", icon: FileText },
];

function dateInputValue(date: string | null | undefined) {
  if (!date) return new Date().toISOString().slice(0, 10);

  return new Date(date).toISOString().slice(0, 10);
}

function Field({
  label,
  name,
  defaultValue,
  placeholder,
  type = "text",
  required = false,
}: {
  label: string;
  name: string;
  defaultValue?: string | number | null;
  placeholder?: string;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="space-y-2">
      <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
        {label}
      </span>

      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue ?? ""}
        placeholder={placeholder}
        className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-100 dark:border-white/10 dark:bg-white/[0.055] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-violet-300/40 dark:focus:bg-white/[0.075] dark:focus:ring-violet-500/10"
      />
    </label>
  );
}

function TextArea({
  label,
  name,
  defaultValue,
  placeholder,
  rows = 4,
  required = false,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  placeholder?: string;
  rows?: number;
  required?: boolean;
}) {
  return (
    <label className="space-y-2">
      <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
        {label}
      </span>

      <textarea
        name={name}
        required={required}
        defaultValue={defaultValue ?? ""}
        placeholder={placeholder}
        rows={rows}
        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-100 dark:border-white/10 dark:bg-white/[0.055] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-violet-300/40 dark:focus:bg-white/[0.075] dark:focus:ring-violet-500/10"
      />
    </label>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4 border-b border-slate-200 p-4 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 items-start gap-3">
        <div className="shrink-0 rounded-2xl border border-violet-200 bg-violet-50 p-3 text-violet-700 dark:border-violet-400/20 dark:bg-violet-400/10 dark:text-violet-200">
          <Icon size={20} />
        </div>

        <div className="min-w-0">
          <h2 className="break-words text-base font-bold text-slate-900 dark:text-white sm:text-lg">
            {title}
          </h2>

          <p className="mt-1 text-sm leading-5 text-slate-500 dark:text-slate-400">
            {description}
          </p>
        </div>
      </div>
    </div>
  );
}

function DeleteButton({
  clienteId,
  tipo,
  id,
}: {
  clienteId: number;
  tipo: "foto" | "evolucao" | "procedimento" | "documento";
  id: number;
}) {
  const [isPending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      size="icon-sm"
      variant="destructive"
      disabled={isPending}
      onClick={() => {
        const nomes: Record<typeof tipo, string> = {
          foto: "esta foto clínica",
          evolucao: "esta evolução clínica",
          procedimento: "este procedimento",
          documento: "este documento",
        };

        if (!window.confirm(`Confirma a exclusão de ${nomes[tipo]}?`)) return;

        startTransition(() => {
          void excluirRegistroClinico(clienteId, tipo, id).catch((error) => {
            window.alert(
              error instanceof Error ? error.message : "Não foi possível excluir o registro.",
            );
          });
        });
      }}
      aria-label="Excluir registro"
    >
      {isPending ? (
        <Loader2 className="animate-spin" />
      ) : (
        <Trash2 />
      )}
    </Button>
  );
}

function CancelarPacoteButton({ pacoteId }: { pacoteId: number }) {
  const [isPending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="outline"
      disabled={isPending}
      onClick={() => {
        if (!window.confirm("Cancelar este pacote? O dinheiro já recebido continua no Financeiro normalmente.")) {
          return;
        }

        startTransition(() => {
          const formData = new FormData();
          formData.set("pacoteId", String(pacoteId));

          void cancelarPacoteCliente(formData).catch((error) => {
            window.alert(
              error instanceof Error ? error.message : "Não foi possível cancelar o pacote.",
            );
          });
        });
      }}
    >
      {isPending ? <Loader2 className="size-4 animate-spin" /> : "Cancelar"}
    </Button>
  );
}

function ExcluirPacoteButton({
  pacoteId,
  valorPago,
}: {
  pacoteId: number;
  valorPago: number;
}) {
  const [isPending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="outline"
      disabled={isPending}
      className="flex-1 text-rose-600"
      onClick={() => {
        const aviso =
          valorPago > 0
            ? `Excluir este pacote? Os ${formatarMoeda(valorPago)} já lançados no Financeiro também serão cancelados.`
            : "Excluir este pacote?";

        if (!window.confirm(aviso)) return;

        startTransition(() => {
          const formData = new FormData();
          formData.set("pacoteId", String(pacoteId));

          void excluirPacoteCliente(formData).catch((error) => {
            window.alert(
              error instanceof Error ? error.message : "Não foi possível excluir o pacote.",
            );
          });
        });
      }}
    >
      {isPending ? <Loader2 className="size-4 animate-spin" /> : "Excluir pacote"}
    </Button>
  );
}

// Baixa a foto de verdade num clique só.
//
// O iPhone/iPad trata IMAGEM de um jeito à parte: mesmo entregando o
// arquivo pronto para download, o Safari ainda mostra uma tela de
// pré-visualização antes de salvar (algo próprio do sistema, não do link
// em si). O caminho que realmente funciona sem tela extra nesses
// aparelhos é abrir o menu nativo de COMPARTILHAR, que já oferece "Salvar
// imagem" direto na galeria de fotos.
//
// Por isso: no iPhone/iPad, abre o menu de compartilhar. Em qualquer outro
// aparelho (computador, a maioria dos Android), continua baixando direto,
// como já funcionava bem.
function BotaoBaixarFoto({
  url,
  nomeArquivo,
  titulo,
  variante = "cartao",
}: {
  url: string;
  nomeArquivo: string | null;
  titulo: string;
  variante?: "cartao" | "ampliada";
}) {
  const [baixando, setBaixando] = useState(false);

  async function baixar() {
    if (baixando) return;
    setBaixando(true);

    try {
      // Sem "no-store": a foto muito provavelmente já foi carregada pelo
      // navegador para exibir na tela, então isso reaproveita o que já
      // está em memória em vez de baixar tudo de novo - mais rápido, e
      // importante para o compartilhar nativo, que só funciona bem quando
      // chamado logo em seguida ao toque da pessoa.
      const resposta = await fetch(url);
      if (!resposta.ok) throw new Error("Falha ao baixar a foto.");

      const blob = await resposta.blob();
      const nomeFinal = nomeArquivo || `${titulo || "foto"}.jpg`;
      const arquivo = new File([blob], nomeFinal, {
        type: blob.type || "image/jpeg",
      });

      if (navigator.canShare?.({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo] });
        return;
      }

      const urlTemporaria = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = urlTemporaria;
      link.download = nomeFinal;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      // Libera a memória depois que o navegador já pegou o arquivo.
      window.setTimeout(() => URL.revokeObjectURL(urlTemporaria), 10_000);
    } catch (erro) {
      // A pessoa cancelou o menu de compartilhar - não é uma falha, só
      // desistiu. Não faz sentido abrir outra coisa nesse caso.
      if (erro instanceof DOMException && erro.name === "AbortError") {
        return;
      }

      // Qualquer outra falha: abre do jeito antigo em vez de deixar sem saída.
      window.open(url, "_blank", "noopener");
    } finally {
      setBaixando(false);
    }
  }

  const estiloCartao =
    "flex size-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-700 disabled:opacity-50 dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/[0.06]";
  const estiloAmpliada =
    "flex size-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-50";

  return (
    <button
      type="button"
      onClick={() => void baixar()}
      disabled={baixando}
      title="Baixar foto"
      aria-label={`Baixar foto ${titulo}`}
      className={variante === "ampliada" ? estiloAmpliada : estiloCartao}
    >
      {baixando ? (
        <Loader2 className={variante === "ampliada" ? "size-5 animate-spin" : "size-4 animate-spin"} />
      ) : (
        <Download size={variante === "ampliada" ? 19 : 16} />
      )}
    </button>
  );
}

// Botão de envio que sabe sozinho quando o formulário está salvando.
// Sem isso, clicar não dava sinal nenhum na tela - e a pessoa acabava
// clicando várias vezes, criando registros repetidos.
function BotaoSalvar({
  children,
  salvandoLabel = "Salvando...",
  className = "w-full",
}: {
  children: ReactNode;
  salvandoLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" className={className} disabled={pending}>
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" />
          {salvandoLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

function EvolucaoCard({
  clienteId,
  evolucao,
}: {
  clienteId: number;
  evolucao: ClienteEvolucaoData;
}) {
  const [editando, setEditando] = useState(false);
  const [titulo, setTitulo] = useState(evolucao.titulo);
  const [descricao, setDescricao] = useState(evolucao.descricao);
  const [isPending, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);

  function salvar() {
    setErro(null);

    startTransition(() => {
      const formData = new FormData();
      formData.set("evolucaoId", String(evolucao.id));
      formData.set("titulo", titulo);
      formData.set("descricao", descricao);

      void editarEvolucaoCliente(formData)
        .then(() => setEditando(false))
        .catch((error) => {
          setErro(
            error instanceof Error
              ? error.message
              : "Não foi possível salvar a alteração.",
          );
        });
    });
  }

  return (
    <article className="min-w-0 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.04] sm:p-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          {editando ? (
            <input
              value={titulo}
              onChange={(event) => setTitulo(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-violet-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-white"
            />
          ) : (
            <p className="break-words font-semibold text-slate-900 dark:text-white">
              {evolucao.titulo}
            </p>
          )}

          <p className="mt-1 text-xs text-slate-500">
            {formatarData(evolucao.dataRegistro)}{" "}
            {evolucao.profissional ? `• ${evolucao.profissional}` : ""}
            {evolucao.totalVersoes > 0 ? (
              <span
                className="ml-1 text-amber-600 dark:text-amber-400"
                title="Esta evolução foi editada depois de salva. O texto anterior fica guardado no histórico do sistema."
              >
                · editada {evolucao.totalVersoes}{" "}
                {evolucao.totalVersoes === 1 ? "vez" : "vezes"}
              </span>
            ) : null}
          </p>
        </div>

        {!editando ? (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setTitulo(evolucao.titulo);
                setDescricao(evolucao.descricao);
                setErro(null);
                setEditando(true);
              }}
              className="h-9 px-3 text-xs"
            >
              <Pencil className="size-3.5" />
              Editar
            </Button>

            <DeleteButton clienteId={clienteId} tipo="evolucao" id={evolucao.id} />
          </div>
        ) : null}
      </div>

      {editando ? (
        <div className="mt-3 space-y-3">
          <textarea
            rows={6}
            value={descricao}
            onChange={(event) => setDescricao(event.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-900 outline-none focus:border-violet-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-white"
          />

          {erro ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {erro}
            </p>
          ) : null}

          <p className="text-[11px] leading-4 text-slate-500">
            O texto atual será guardado no histórico antes de salvar, para o
            registro clínico continuar rastreável.
          </p>

          <div className="flex gap-2">
            <Button
              type="button"
              onClick={salvar}
              disabled={isPending || !titulo.trim() || !descricao.trim()}
              className="flex-1"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                "Salvar alteração"
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => {
                setTitulo(evolucao.titulo);
                setDescricao(evolucao.descricao);
                setErro(null);
                setEditando(false);
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300">
          {evolucao.descricao}
        </p>
      )}
    </article>
  );
}

// Agrupa as fotos por dia (mais recente primeiro) para exibi-las em blocos
// com um cabecalho de data, em vez de uma grade unica onde tudo se mistura
// quando a cliente tem varios retornos.
// Mostra a foto; se o arquivo nao abrir (por exemplo, nao existe mais no Drive),
// mostra um aviso claro no lugar do quadrado vazio.
function ImagemDaFoto({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  // "carregando" -> tenta de novo sozinho 1 vez -> se ainda falhar, pergunta
  // ao servidor se a foto sumiu do Drive (so ai diz "nao encontrada").
  const [tentativa, setTentativa] = useState(0);
  const [situacao, setSituacao] = useState<"ok" | "nao-carregou" | "sumiu">("ok");

  function quandoFalhar() {
    if (tentativa === 0) {
      window.setTimeout(() => setTentativa(1), 1200 + Math.random() * 800);
      return;
    }
    fetch(src, { method: "GET", cache: "no-store" })
      .then((resposta) => {
        void resposta.body?.cancel().catch(() => undefined);
        setSituacao(resposta.status === 404 ? "sumiu" : resposta.ok ? "ok" : "nao-carregou");
        if (resposta.ok) setTentativa((atual) => atual + 1);
      })
      .catch(() => setSituacao("nao-carregou"));
  }

  if (situacao === "sumiu") {
    return (
      <div className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-2 p-4 text-center text-slate-500 dark:text-slate-300">
        <AlertTriangle className="size-6 text-amber-500" />
        <p className="text-sm font-semibold">Foto não encontrada no Drive</p>
        <p className="text-xs">
          O arquivo não existe mais. Você pode excluir este registro e enviar a foto de novo.
        </p>
      </div>
    );
  }

  if (situacao === "nao-carregou") {
    return (
      <button
        type="button"
        onClick={() => {
          setSituacao("ok");
          setTentativa((atual) => atual + 1);
        }}
        className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-2 p-4 text-center text-slate-500 dark:text-slate-300"
      >
        <RefreshCw className="size-6 text-violet-500" />
        <p className="text-sm font-semibold">A foto não carregou agora</p>
        <p className="text-xs">Toque para tentar de novo.</p>
      </button>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={tentativa}
      src={tentativa === 0 ? src : `${src}${src.includes("?") ? "&" : "?"}t=${tentativa}`}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={className}
      onError={quandoFalhar}
    />
  );
}

function agruparFotosPorData(fotos: ClienteFotoData[]) {
  const grupos = new Map<string, { rotulo: string; fotos: ClienteFotoData[] }>();

  for (const foto of fotos) {
    const data = new Date(foto.dataRegistro);
    const valido = !Number.isNaN(data.getTime());
    const chave = valido
      ? `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(
          data.getDate(),
        ).padStart(2, "0")}`
      : "sem-data";

    const rotulo = valido
      ? new Intl.DateTimeFormat("pt-BR", {
          day: "2-digit",
          month: "long",
          year: "numeric",
        }).format(data)
      : "Sem data registrada";

    if (!grupos.has(chave)) {
      grupos.set(chave, { rotulo, fotos: [] });
    }

    grupos.get(chave)!.fotos.push(foto);
  }

  return Array.from(grupos.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([chave, valor]) => ({ chave, ...valor }));
}

export function ClienteClinicoTabs({
  data,
  initialTab = "anamnese",
}: Props) {
  const [activeTab, setActiveTab] =
    useState<AbaClinica>(initialTab);
  const [resumoMobileAberto, setResumoMobileAberto] =
    useState(false);
  const [fotoAberta, setFotoAberta] = useState<ClienteFotoData | null>(null);

  // Guarda apenas as datas que a usuaria FECHOU. Assim, por padrao, o grupo
  // mais recente ja aparece aberto e os demais tambem - e o que ela fechar
  // continua fechado enquanto estiver na ficha.
  // Guarda quais grupos de data estão ABERTOS. Antes guardava os fechados,
  // ou seja, tudo abria de uma vez - com várias visitas a página ficava
  // enorme e era preciso rolar muito. Agora só o grupo mais recente abre
  // sozinho, e os demais ficam recolhidos até você clicar.
  // Guarda o estado de CADA grupo individualmente (aberto ou fechado),
  // só para os que a pessoa já tocou. Os que nunca foram tocados usam o
  // padrão: só o primeiro (visita mais recente) começa aberto.
  //
  // Antes isso era um único array de "abertos", e assim que qualquer
  // grupo era tocado, todos os outros paravam de usar o padrão - o
  // primeiro grupo podia fechar sozinho, ou tudo podia parecer abrir de
  // uma vez, dependendo da ordem dos cliques.
  const [estadoGrupos, setEstadoGrupos] = useState<Record<string, boolean>>(
    {},
  );

  function alternarGrupo(chave: string, abertoAtual: boolean) {
    setEstadoGrupos((atual) => ({ ...atual, [chave]: !abertoAtual }));
  }

  function grupoEstaAberto(chave: string, indice: number) {
    if (chave in estadoGrupos) return estadoGrupos[chave];
    return indice === 0;
  }
  const [evolucaoPendenteSelecionada, setEvolucaoPendenteSelecionada] =
    useState<number | null>(null);
  const [evolucoesPendentesResolvidas, setEvolucoesPendentesResolvidas] =
    useState<number[]>([]);

  const [versaoAnamneseSelecionadaId, setVersaoAnamneseSelecionadaId] =
    useState<number | null>(null);

  const [procedimentoAnamnese, setProcedimentoAnamnese] =
    useState(
      nomeCanonicoAnamnese(
        data.anamnese?.procedimento ||
          data.procedimentos[0]?.nome ||
          "Limpeza de pele",
      ),
    );

  function ativarAba(tab: AbaClinica) {
    setActiveTab(tab);
    setResumoMobileAberto(false);

    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${tab}`);
    }
  }

  useEffect(() => {
    const hash = window.location.hash.replace(
      "#",
      "",
    ) as AbaClinica;

    if (abas.some((aba) => aba.id === hash)) {
      setActiveTab(hash);
    }

    // Quando um botao da ficha (ex.: aviso de pacote) muda o endereco para
    // "#pacotes", abre a aba certa e rola ate ela.
    function aoMudarEndereco() {
      const novo = window.location.hash.replace("#", "") as AbaClinica;
      if (!abas.some((aba) => aba.id === novo)) return;
      setActiveTab(novo);
      window.setTimeout(() => {
        document
          .getElementById(novo)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }

    window.addEventListener("hashchange", aoMudarEndereco);
    return () => window.removeEventListener("hashchange", aoMudarEndereco);
  }, []);

  useEffect(() => {
    if (!fotoAberta) return;

    const overflowAnterior = document.body.style.overflow;
    const fecharComEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFotoAberta(null);
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", fecharComEscape);

    return () => {
      document.body.style.overflow = overflowAnterior;
      window.removeEventListener("keydown", fecharComEscape);
    };
  }, [fotoAberta]);

  const resumo = useMemo(() => {
    const totalProcedimentos = data.procedimentos.length;
    const totalEvolucoes = data.evolucoes.length;
    const totalFotos = data.fotos.length;

    const valorProcedimentos = data.procedimentos.reduce(
      (total, item) => total + item.valor,
      0,
    );

    return {
      totalProcedimentos,
      totalEvolucoes,
      totalFotos,
      valorProcedimentos,
    };
  }, [data]);

  // Historico por dia: procedimentos + produtos comprados no mesmo dia.
  const historicoPorDia = useMemo(() => {
    const diaDe = (iso: string) =>
      new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const dias = new Map<
      string,
      {
        dia: string;
        data: string;
        procedimentos: typeof data.procedimentos;
        produtos: { chave: string; descricao: string; quantidade: number; valorTotal: number }[];
      }
    >();
    const pegar = (iso: string) => {
      const dia = diaDe(iso);
      const atual = dias.get(dia) ?? { dia, data: iso, procedimentos: [], produtos: [] };
      dias.set(dia, atual);
      return atual;
    };
    for (const procedimento of data.procedimentos) {
      pegar(procedimento.dataProcedimento).procedimentos.push(procedimento);
    }
    for (const compra of data.compras ?? []) {
      const grupo = pegar(compra.data);
      compra.itens.forEach((item, indice) =>
        grupo.produtos.push({ chave: `${compra.id}-${indice}`, ...item }),
      );
    }
    return [...dias.values()].sort((a, b) => b.dia.localeCompare(a.dia));
  }, [data]);

  const procedimentosDisponiveis = Array.from(
    new Set([
      ...data.procedimentos.map(
        (procedimento) => procedimento.nome,
      ),
      ...(data.anamneses
        .map((ficha) => ficha.procedimento)
        .filter(Boolean) as string[]),
      ...(data.anamneseModelos
        .map((modelo) => modelo.procedimentoNome)
        .filter(Boolean) as string[]),
      ...procedimentosAnamnesePadrao,
    ]),
  );

  const evolucoesPendentesVisiveis = data.evolucoesPendentes.filter(
    (item) => !evolucoesPendentesResolvidas.includes(item.id),
  );
  const evolucaoPendenteAtual =
    evolucoesPendentesVisiveis.find(
      (item) => item.id === evolucaoPendenteSelecionada,
    ) || null;

  const historicoAnamneseAtual = data.anamneses.filter(
    (ficha) =>
      nomeCanonicoAnamnese(ficha.procedimento) ===
      nomeCanonicoAnamnese(procedimentoAnamnese),
  );

  const anamneseAtual =
    historicoAnamneseAtual.find(
      (ficha) => ficha.id === versaoAnamneseSelecionadaId,
    ) ??
    historicoAnamneseAtual[0] ??
    null;

  const modeloAnamneseAtual = fichaDoProcedimento(data.anamneseModelos, procedimentoAnamnese, nomeCanonicoAnamnese);

  return (
    <section className="app-mobile-safe space-y-5 sm:space-y-6">
      <button
        type="button"
        onClick={() => setResumoMobileAberto((aberto) => !aberto)}
        aria-expanded={resumoMobileAberto}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:hidden"
      >
        <span className="min-w-0">
          <span className="block text-sm font-bold text-slate-900 dark:text-white">
            Resumo clínico e financeiro
          </span>
          <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
            Oculto por padrão no celular para preservar a privacidade da cliente.
          </span>
        </span>
        <ChevronDown
          size={19}
          className={`shrink-0 text-slate-500 transition-transform ${
            resumoMobileAberto ? "rotate-180" : ""
          }`}
        />
      </button>

      <div
        className={`${
          resumoMobileAberto ? "grid" : "hidden"
        } min-w-0 gap-3 sm:grid sm:grid-cols-2 xl:grid-cols-4`}
      >
        <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              Anamnese
            </p>

            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
              <ClipboardList size={17} />
            </div>
          </div>

          <h3 className="mt-3 break-words text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
            {data.anamneses.length > 0
              ? `${data.anamneses.length} ficha(s)`
              : "Pendente"}
          </h3>

          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
            {data.anamnese
              ? `Última atualização em ${formatarData(
                  data.anamnese.updatedAt,
                )}`
              : "Ficha clínica ainda não registrada"}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              Procedimentos
            </p>

            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <Stethoscope size={17} />
            </div>
          </div>

          <h3 className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
            {resumo.totalProcedimentos}
          </h3>

          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
            {formatarMoeda(
              resumo.valorProcedimentos,
            )}{" "}
            registrados
          </p>

        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              Evoluções
            </p>

            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300">
              <Activity size={17} />
            </div>
          </div>

          <h3 className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
            {resumo.totalEvolucoes}
          </h3>

          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
            Acompanhamentos clínicos
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              Fotos
            </p>

            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300">
              <ImageIcon size={17} />
            </div>
          </div>

          <h3 className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
            {resumo.totalFotos}
          </h3>

          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
            Antes, depois e evolução
          </p>
        </div>
      </div>

      <div className="min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.055]">
        <div className="touch-scroll-x scrollbar-premium flex max-w-full gap-2 overflow-x-auto border-b border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/[0.025] sm:p-4">
          {abas.map((aba) => {
            const Icon = aba.icon;
            const selected = activeTab === aba.id;

            return (
              <button
                key={aba.id}
                type="button"
                onClick={() => ativarAba(aba.id)}
                data-mobile-action="true"
                aria-pressed={selected}
                className={`flex shrink-0 items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold transition active:scale-[0.98] ${
                  selected
                    ? "bg-violet-600 text-white shadow-md shadow-violet-600/20 dark:bg-violet-500 dark:text-white"
                    : "text-slate-500 hover:bg-white hover:text-slate-900 hover:shadow-sm dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
                }`}
              >
                <Icon size={16} />
                {aba.label}
              </button>
            );
          })}
        </div>

        {activeTab === "anamnese" && (
          <div id="anamnese">
            <SectionHeader
              icon={ClipboardList}
              title="Anamnese do procedimento"
              description="Preenchimento otimizado para celular, com perguntas em sequência, rascunho, assinatura, PDF e histórico por versão."
            />

            <div className="min-w-0 space-y-5 p-4 sm:p-6">
              <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <label className="space-y-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Procedimento da anamnese
                  </span>
                  <select
                    name="procedimentoVisual"
                    value={procedimentoAnamnese}
                    onChange={(event) => {
                      setProcedimentoAnamnese(event.target.value);
                      setVersaoAnamneseSelecionadaId(null);
                    }}
                    className="premium-input h-13 w-full text-base"
                  >
                    {procedimentosDisponiveis.map((procedimento) => (
                      <option key={procedimento} value={procedimento}>
                        {procedimento}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="rounded-2xl border border-cyan-200 bg-cyan-50 p-4 text-xs leading-5 text-cyan-800 dark:border-cyan-300/20 dark:bg-cyan-400/10 dark:text-cyan-100">
                  Toque nas respostas e role a tela normalmente. Todas as perguntas ficam uma abaixo da outra, e os campos de detalhe aparecem somente quando necessários.
                </div>
              </div>

              <AnamneseMobileForm
                key={`${procedimentoAnamnese}-${anamneseAtual?.id ?? "nova"}`}
                clienteId={data.id}
                clienteNome={data.nome}
                clienteTelefone={data.whatsapp || data.telefone}
                procedimento={procedimentoAnamnese}
                modelo={modeloAnamneseAtual}
                fichaAtual={anamneseAtual}
                historico={historicoAnamneseAtual}
                respostas={data.anamneseRespostas}
                onSelecionarVersao={setVersaoAnamneseSelecionadaId}
              />
            </div>
          </div>
        )}

        {activeTab === "fotos" && (
          <div id="fotos">
            <SectionHeader
              icon={ImageIcon}
              title="Fotos da cliente"
              description="Registro visual privado de antes, depois, evolução e intercorrências."
            />

            <div className="grid min-w-0 gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
              <ClienteFotoUploadForm
                clienteId={data.id}
                driveConfigurado={data.driveConfigurado}
              />

              {data.fotos.length > 0 ? (
                <div className="space-y-8">
                  {agruparFotosPorData(data.fotos).map((grupo, indiceGrupo) => {
                    const aberto = grupoEstaAberto(grupo.chave, indiceGrupo);

                    return (
                    <section key={grupo.chave} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => alternarGrupo(grupo.chave, aberto)}
                        aria-expanded={aberto}
                        className="mb-3 flex w-full items-center gap-3 rounded-xl px-1 py-1 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                      >
                        <ChevronDown
                          size={18}
                          className={`shrink-0 text-slate-400 transition-transform ${
                            aberto
                              ? ""
                              : "-rotate-90"
                          }`}
                        />

                        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
                          {grupo.rotulo}
                        </h3>

                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-white/[0.06] dark:text-slate-400">
                          {grupo.fotos.length}{" "}
                          {grupo.fotos.length === 1 ? "foto" : "fotos"}
                        </span>

                        <div className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
                      </button>

                      {aberto ? (
                      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {grupo.fotos.map((foto) => (
                    <article
                      key={foto.id}
                      className="min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      <button
                        type="button"
                        onClick={() => setFotoAberta(foto)}
                        className="group relative block aspect-[4/3] w-full bg-slate-100 text-left dark:bg-slate-950/60"
                        aria-label={`Abrir foto ${foto.titulo}`}
                      >
                        <ImagemDaFoto
                          src={foto.url}
                          alt={foto.titulo}
                          className="h-full w-full object-contain"
                        />
                        <span className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-full bg-slate-950/75 text-white opacity-90 shadow-lg transition group-hover:scale-105 group-hover:bg-slate-950">
                          <Maximize2 size={17} />
                        </span>
                      </button>

                      <div className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="break-words font-semibold text-slate-900 dark:text-white">
                              {foto.titulo}
                            </p>

                            <p className="mt-1 text-xs text-slate-500">
                              {foto.tipo} • {formatarData(foto.dataRegistro)}
                            </p>

                            {foto.procedimento ? (
                              <p className="mt-1 break-words text-xs font-medium text-slate-600 dark:text-slate-300">
                                {foto.procedimento}
                              </p>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <BotaoBaixarFoto
                              url={
                                foto.armazenamento === "GOOGLE_DRIVE"
                                  ? `/api/clientes/fotos/${foto.id}/arquivo?download=1`
                                  : foto.url
                              }
                              nomeArquivo={foto.nomeArquivo}
                              titulo={foto.titulo}
                            />

                            <DeleteButton
                              clienteId={data.id}
                              tipo="foto"
                              id={foto.id}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-200">
                            {foto.armazenamento === "GOOGLE_DRIVE" ? "Drive privado" : "Link antigo"}
                          </span>
                          {foto.tamanhoBytes ? (
                            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600 dark:bg-white/[0.06] dark:text-slate-300">
                              {(foto.tamanhoBytes / 1024 / 1024).toFixed(1)} MB
                            </span>
                          ) : null}
                        </div>

                        {foto.descricao ? (
                          <p className="text-sm leading-6 text-slate-600 dark:text-slate-400">
                            {foto.descricao}
                          </p>
                        ) : null}
                      </div>
                    </article>
                        ))}
                      </div>
                      ) : null}
                    </section>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={ImageIcon}
                  title="Nenhuma foto registrada"
                  text="Tire uma foto ou escolha uma imagem da galeria. O arquivo será armazenado de forma privada no Google Drive."
                />
              )}
            </div>
          </div>
        )}

        {activeTab === "evolucao" && (
          <div id="evolucao">
            <SectionHeader
              icon={Activity}
              title="Evolução clínica"
              description="Acompanhamento técnico e observações de cada etapa."
            />

            {evolucoesPendentesVisiveis.length > 0 ? (
              <div className="mx-4 mt-4 rounded-3xl border border-amber-200 bg-amber-50 p-4 sm:mx-6 sm:p-5">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-700" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-amber-950">
                      {evolucoesPendentesVisiveis.length} evolução(ões) pendente(s)
                    </p>
                    <p className="mt-1 text-sm leading-5 text-amber-800">
                      Estes atendimentos foram finalizados e ainda aguardam o registro clínico.
                    </p>
                    <div className="mt-3 space-y-2">
                      {evolucoesPendentesVisiveis.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setEvolucaoPendenteSelecionada(item.id)}
                          disabled={!data.podeRegistrarEvolucao}
                          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-white px-3 py-3 text-left transition hover:border-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-bold text-slate-900">
                              {item.procedimento}
                            </span>
                            <span className="mt-0.5 block text-xs text-slate-500">
                              {formatarData(item.data)}
                              {item.profissional ? ` • ${item.profissional}` : ""}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-bold text-amber-700">
                            {data.podeRegistrarEvolucao ? "Registrar" : "Sem permissão"}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="grid min-w-0 gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
              <form
                action={criarEvolucaoCliente}
                className="h-fit space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-5 dark:border-white/10 dark:bg-white/[0.04]"
              >
                <input
                  type="hidden"
                  name="clienteId"
                  value={data.id}
                />

                <Field
                  label="Procedimento"
                  name="titulo"
                  required
                  placeholder="Ex: Limpeza de pele"
                />

                <Field
                  label="Profissional"
                  name="profissional"
                  placeholder="Responsável pelo registro"
                />

                <Field
                  label="Data"
                  name="dataRegistro"
                  type="date"
                  defaultValue={dateInputValue(
                    new Date().toISOString(),
                  )}
                />

                <TextArea
                  label="Descrição da evolução"
                  name="descricao"
                  required
                  rows={5}
                />

                <BotaoSalvar salvandoLabel="Salvando evolução...">
                  <Plus size={17} />
                  Registrar evolução
                </BotaoSalvar>
              </form>

              <div className="min-w-0 space-y-4">
                {data.evolucoes.length > 0 ? (
                  data.evolucoes.map((evolucao) => (
                    <div key={evolucao.id} className="min-w-0">
                      <EvolucaoCard clienteId={data.id} evolucao={evolucao} />
                    </div>
                  ))
                ) : (
                  <EmptyState
                    icon={Activity}
                    title="Nenhuma evolução registrada"
                    text="Registre observações clínicas ao longo dos atendimentos."
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === "procedimentos" && (
          <div id="procedimentos">
            <SectionHeader
              icon={Stethoscope}
              title="Procedimentos"
              description="Tudo o que ela fez e comprou, por dia: procedimentos, valores e produtos."
            />

            <div className="grid min-w-0 gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
              <form
                action={criarProcedimentoCliente}
                className="order-2 h-fit space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-5 dark:border-white/10 dark:bg-white/[0.04] lg:order-none"
              >
                <input
                  type="hidden"
                  name="clienteId"
                  value={data.id}
                />

                <Field
                  label="Procedimento"
                  name="nome"
                  required
                  placeholder="Ex: Limpeza de pele"
                />

                <Field
                  label="Profissional"
                  name="profissional"
                />

                <Field
                  label="Valor"
                  name="valor"
                  type="text"
                  placeholder="0,00"
                />

                <Field
                  label="Status"
                  name="status"
                  defaultValue="Realizado"
                />

                <Field
                  label="Data"
                  name="dataProcedimento"
                  type="date"
                  defaultValue={dateInputValue(
                    new Date().toISOString(),
                  )}
                />

                <TextArea
                  label="Observações"
                  name="observacoes"
                  rows={3}
                />

                <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                  Isto só anota na ficha: <strong>não entra no caixa</strong>. Procedimento feito e cobrado no
                  atendimento vai em Finalizar atendimento &gt; &quot;Outros procedimentos fechados agora&quot;.
                </p>

                <BotaoSalvar salvandoLabel="Salvando procedimento...">
                  <Plus size={17} />
                  Registrar procedimento
                </BotaoSalvar>
              </form>

              {/* No celular o historico vem antes do formulario manual. */}
              <div className="order-1 min-w-0 space-y-4 lg:order-none">
                {historicoPorDia.length > 0 ? (
                  historicoPorDia.map((grupo) => (
                    <section
                      key={grupo.dia}
                      className="min-w-0 space-y-3 rounded-3xl border border-slate-200 bg-slate-50/60 p-3 dark:border-white/10 dark:bg-white/[0.025] sm:p-4"
                    >
                      <div className="flex items-baseline justify-between gap-3 px-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {formatarData(grupo.data)}
                        </p>
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Total do dia{" "}
                          {formatarMoeda(
                            grupo.procedimentos.reduce((soma, item) => soma + item.valor, 0) +
                              grupo.produtos.reduce((soma, item) => soma + item.valorTotal, 0),
                          )}
                        </p>
                      </div>
                  {grupo.procedimentos.map(
                    (procedimento) => (
                      <article
                        key={procedimento.id}
                        className="min-w-0 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.04] sm:p-5"
                      >
                        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                          <div className="min-w-0">
                            <p className="break-words font-semibold text-slate-900 dark:text-white">
                              {procedimento.nome}
                            </p>

                            <p className="mt-1 text-xs text-slate-500">
                              {formatarData(
                                procedimento.dataProcedimento,
                              )}{" "}
                              {procedimento.profissional
                                ? `• ${procedimento.profissional}`
                                : ""}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300">
                              {procedimento.status}
                            </span>

                            <DeleteButton
                              clienteId={data.id}
                              tipo="procedimento"
                              id={procedimento.id}
                            />
                          </div>
                        </div>

                        <p className="mt-4 text-lg font-bold text-emerald-700 dark:text-emerald-300">
                          {formatarMoeda(
                            procedimento.valor,
                          )}
                        </p>

                        {procedimento.observacoes ? (
                          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-slate-400">
                            {procedimento.observacoes}
                          </p>
                        ) : null}
                      </article>
                    ),
                  )}
                      {grupo.produtos.length > 0 ? (
                        <article className="min-w-0 rounded-3xl border border-violet-200 bg-white p-4 shadow-sm dark:border-violet-400/20 dark:bg-white/[0.04] sm:p-5">
                          <p className="text-xs font-bold uppercase tracking-wide text-violet-600 dark:text-violet-300">
                            Produtos comprados
                          </p>
                          <ul className="mt-2 space-y-1.5">
                            {grupo.produtos.map((item) => (
                              <li key={item.chave} className="flex items-start justify-between gap-3 text-sm">
                                <span className="min-w-0 break-words text-slate-700 dark:text-slate-300">
                                  {item.quantidade}x {item.descricao}
                                </span>
                                <strong className="shrink-0 text-slate-900 dark:text-white">
                                  {formatarMoeda(item.valorTotal)}
                                </strong>
                              </li>
                            ))}
                          </ul>
                        </article>
                      ) : null}
                    </section>
                  ))
                ) : (
                  <EmptyState
                    icon={Stethoscope}
                    title="Nenhum procedimento registrado"
                    text="Cadastre procedimentos clínicos diretamente no perfil da cliente."
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === "pacotes" && (
          <div id="pacotes">
            <SectionHeader
              icon={Wallet}
              title="Pacotes"
              description="Pacotes fechados com a cliente e o saldo que ainda falta receber."
            />

            <div className="grid min-w-0 gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
              <form
                action={criarPacoteCliente}
                className="h-fit space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-5 dark:border-white/10 dark:bg-white/[0.04]"
              >
                <input type="hidden" name="clienteId" value={data.id} />

                {/* Escolher o procedimento preenche nome, valor e sessoes. */}
                <PacoteProcedimentoCampos procedimentos={data.procedimentosPacote ?? []} />

                <div className="grid grid-cols-2 gap-3">
                  <Field label="Sessões já feitas" name="sessoesFeitas" type="number" placeholder="0" />
                  <Field
                    label="Adiantado agora"
                    name="valorAdiantado"
                    type="text"
                    placeholder="0,00"
                  />
                </div>

                {/* Quando a cliente pagou o pacote dentro do atendimento (o
                    valor ja entrou no caixa pela finalizacao). */}
                <label className="flex items-start gap-2 rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs text-violet-900 dark:border-violet-400/30 dark:bg-violet-500/10 dark:text-violet-100">
                  <input type="checkbox" name="pagoNoAtendimento" className="mt-0.5 size-4 shrink-0 accent-violet-600" />
                  <span>
                    <strong className="block">Já foi pago no atendimento</strong>
                    O valor já entrou no caixa quando o atendimento foi finalizado.
                    O pacote fica registrado sem lançar dinheiro de novo (o
                    &quot;Adiantado agora&quot; é ignorado).
                  </span>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Forma de pagamento
                    </span>
                    <select
                      name="formaPagamentoConfigId"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-white"
                    >
                      <option value="">Não informada</option>
                      {data.formasPagamento.map((forma) => (
                        <option key={forma.id} value={forma.id}>
                          {forma.nome}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Conta
                    </span>
                    <select
                      name="contaFinanceiraId"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-white"
                    >
                      <option value="">Conta principal</option>
                      {data.contas.map((conta) => (
                        <option key={conta.id} value={conta.id}>
                          {conta.nome}
                          {conta.principal ? " · principal" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <Field label="Data do adiantamento" name="data" type="date" defaultValue={dateInputValue(null)} />

                <TextArea
                  label="Observações (opcional)"
                  name="observacoes"
                  placeholder="Ex: pacote combinado na avaliação de hoje"
                />

                <p className="text-[11px] leading-4 text-slate-500">
                  Se preencher &quot;Adiantado agora&quot;, esse valor já entra
                  como uma entrada de verdade no Financeiro, na categoria
                  Pacotes. Deixe em branco se ainda não recebeu nada.
                </p>

                <BotaoSalvar salvandoLabel="Criando pacote...">
                  Criar pacote
                </BotaoSalvar>
              </form>

              <div className="min-w-0 space-y-3">
                {data.pacotes.length > 0 ? (
                  data.pacotes.map((pacote) => {
                    const saldo = Math.max(0, pacote.valorTotal - pacote.valorPago);
                    const quitado = pacote.status === "Quitado";
                    const cancelado = pacote.status === "Cancelado";

                    return (
                      <article
                        key={pacote.id}
                        className={`rounded-2xl border p-4 ${
                          cancelado
                            ? "border-slate-200 bg-slate-50 opacity-60 dark:border-white/10 dark:bg-white/[0.02]"
                            : quitado
                              ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-400/20 dark:bg-emerald-500/5"
                              : "border-amber-200 bg-amber-50/60 dark:border-amber-400/20 dark:bg-amber-500/5"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900 dark:text-white">
                              {pacote.descricao}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              Total {pacote.valorTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                              {" · "}
                              Pago {pacote.valorPago.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                            </p>
                          </div>

                          <span
                            className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                              cancelado
                                ? "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300"
                                : quitado
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                            }`}
                          >
                            {pacote.status}
                          </span>
                        </div>

                        {!cancelado ? (
                          <p
                            className={`mt-2 text-lg font-bold ${
                              quitado
                                ? "text-emerald-700 dark:text-emerald-300"
                                : "text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {quitado
                              ? "Quitado"
                              : `Falta ${saldo.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`}
                          </p>
                        ) : null}

                        {pacote.pagoNoAtendimento ? (
                          <p className="mt-1 text-xs font-semibold text-violet-700 dark:text-violet-300">
                            Pago no atendimento (o valor já está no caixa).
                          </p>
                        ) : null}

                        {pacote.sessoes && !cancelado ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-violet-200 bg-white/70 px-3 py-2 dark:border-violet-400/20 dark:bg-white/[0.04]">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                              Sessões: {pacote.sessoesFeitas} de {pacote.sessoes} feitas
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                pacote.sessoesFeitas >= pacote.sessoes
                                  ? "text-emerald-700 dark:text-emerald-300"
                                  : "text-violet-700 dark:text-violet-300"
                              }`}
                            >
                              {pacote.sessoesFeitas >= pacote.sessoes
                                ? "· todas feitas"
                                : `· faltam ${pacote.sessoes - pacote.sessoesFeitas}`}
                            </span>
                            <form action={ajustarSessaoPacote} className="ml-auto flex gap-1.5">
                              <input type="hidden" name="pacoteId" value={pacote.id} />
                              <button
                                type="submit"
                                name="passo"
                                value="-1"
                                disabled={pacote.sessoesFeitas <= 0}
                                aria-label="Tirar uma sessão"
                                className="size-8 rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-700 disabled:opacity-40 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
                              >
                                −
                              </button>
                              <button
                                type="submit"
                                name="passo"
                                value="1"
                                disabled={pacote.sessoesFeitas >= pacote.sessoes}
                                aria-label="Marcar mais uma sessão feita"
                                className="size-8 rounded-lg bg-violet-600 text-sm font-bold text-white disabled:opacity-40"
                              >
                                +
                              </button>
                            </form>
                          </div>
                        ) : null}

                        {pacote.observacoes ? (
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{pacote.observacoes}</p>
                        ) : null}

                        {pacote.status === "Aberto" ? (
                          <details className="mt-3 group">
                            <summary className="cursor-pointer list-none rounded-xl border border-slate-200 px-3 py-2 text-center text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5">
                              Registrar pagamento
                            </summary>

                            <form action={registrarPagamentoPacote} className="mt-3 space-y-3 rounded-xl border border-slate-200 p-3 dark:border-white/10">
                              <input type="hidden" name="pacoteId" value={pacote.id} />

                              <div className="grid grid-cols-2 gap-3">
                                <Field label="Valor" name="valor" type="text" required placeholder="0,00" />
                                <Field label="Data" name="data" type="date" defaultValue={dateInputValue(null)} />
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <label className="space-y-1.5">
                                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                    Forma de pagamento
                                  </span>
                                  <select
                                    name="formaPagamentoConfigId"
                                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-white"
                                  >
                                    <option value="">Não informada</option>
                                    {data.formasPagamento.map((forma) => (
                                      <option key={forma.id} value={forma.id}>
                                        {forma.nome}
                                      </option>
                                    ))}
                                  </select>
                                </label>

                                <label className="space-y-1.5">
                                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                    Conta
                                  </span>
                                  <select
                                    name="contaFinanceiraId"
                                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-white"
                                  >
                                    <option value="">Conta principal</option>
                                    {data.contas.map((conta) => (
                                      <option key={conta.id} value={conta.id}>
                                        {conta.nome}
                                        {conta.principal ? " · principal" : ""}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </div>

                              <div className="flex gap-2">
                                <BotaoSalvar
                                  className="flex-1"
                                  salvandoLabel="Salvando..."
                                >
                                  Salvar pagamento
                                </BotaoSalvar>

                                <CancelarPacoteButton pacoteId={pacote.id} />
                              </div>
                            </form>
                          </details>
                        ) : null}

                        <details className="mt-2">
                          <summary className="cursor-pointer list-none rounded-xl border border-slate-200 px-3 py-2 text-center text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5">
                            Editar ou excluir pacote
                          </summary>

                          <form
                            action={editarPacoteCliente}
                            className="mt-3 space-y-3 rounded-xl border border-slate-200 p-3 dark:border-white/10"
                          >
                            <input type="hidden" name="pacoteId" value={pacote.id} />

                            <Field
                              label="Nome do pacote"
                              name="descricao"
                              type="text"
                              required
                              defaultValue={pacote.descricao}
                            />
                            <Field
                              label="Valor total (R$)"
                              name="valorTotal"
                              type="text"
                              required
                              defaultValue={pacote.valorTotal.toLocaleString("pt-BR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            />
                            <div className="grid grid-cols-2 gap-3">
                              <Field label="Nº de sessões" name="sessoes" type="number" defaultValue={pacote.sessoes ?? ""} />
                              <Field label="Sessões feitas" name="sessoesFeitas" type="number" defaultValue={pacote.sessoesFeitas} />
                            </div>

                            <div className="flex gap-2">
                              <BotaoSalvar className="flex-1" salvandoLabel="Salvando...">
                                Salvar alterações
                              </BotaoSalvar>
                              <ExcluirPacoteButton
                                pacoteId={pacote.id}
                                valorPago={pacote.pagoNoAtendimento ? 0 : pacote.valorPago}
                              />
                            </div>
                          </form>
                        </details>
                      </article>
                    );
                  })
                ) : (
                  <EmptyState
                    icon={Wallet}
                    title="Nenhum pacote registrado"
                    text="Use o formulário ao lado quando a cliente fechar um pacote com adiantamento, para acompanhar o saldo que ainda falta."
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === "documentos" && (
          <div id="documentos">
            <SectionHeader
              icon={FileText}
              title="Documentos"
              description="Termos, fichas, contratos e links úteis da cliente."
            />

            <div className="grid min-w-0 gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
              <form
                action={criarDocumentoCliente}
                className="h-fit space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-5 dark:border-white/10 dark:bg-white/[0.04]"
              >
                <input
                  type="hidden"
                  name="clienteId"
                  value={data.id}
                />

                <Field
                  label="Título"
                  name="titulo"
                  required
                  placeholder="Ex: Termo de consentimento"
                />

                <Field
                  label="Tipo"
                  name="tipo"
                  defaultValue="Documento"
                />

                <Field
                  label="Link do documento"
                  name="url"
                  placeholder="URL do arquivo, se houver"
                />

                <Field
                  label="Data"
                  name="dataRegistro"
                  type="date"
                  defaultValue={dateInputValue(
                    new Date().toISOString(),
                  )}
                />

                <TextArea
                  label="Observações"
                  name="observacoes"
                  rows={4}
                />

                <BotaoSalvar salvandoLabel="Salvando documento...">
                  <Plus size={17} />
                  Adicionar documento
                </BotaoSalvar>
              </form>

              <div className="min-w-0 space-y-4">
                {data.documentos.length > 0 ? (
                  data.documentos.map((documento) => (
                    <article
                      key={documento.id}
                      className="min-w-0 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.04] sm:p-5"
                    >
                      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                        <div className="min-w-0">
                          <p className="break-words font-semibold text-slate-900 dark:text-white">
                            {documento.titulo}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            {documento.tipo} •{" "}
                            {formatarData(
                              documento.dataRegistro,
                            )}
                          </p>
                        </div>

                        <DeleteButton
                          clienteId={data.id}
                          tipo="documento"
                          id={documento.id}
                        />
                      </div>

                      {documento.url ? (
                        <a
                          href={documento.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-4 inline-flex text-sm font-semibold text-violet-700 transition hover:text-violet-800 dark:text-violet-300 dark:hover:text-violet-200"
                        >
                          Abrir documento
                        </a>
                      ) : null}

                      {documento.observacoes ? (
                        <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-slate-400">
                          {documento.observacoes}
                        </p>
                      ) : null}
                    </article>
                  ))
                ) : (
                  <EmptyState
                    icon={FileText}
                    title="Nenhum documento registrado"
                    text="Adicione termos, fichas e documentos importantes da cliente."
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <RegistrarEvolucaoPendenteModal
        open={Boolean(evolucaoPendenteAtual)}
        item={evolucaoPendenteAtual}
        temProxima={evolucoesPendentesVisiveis.length > 1}
        onClose={() => setEvolucaoPendenteSelecionada(null)}
        onSaved={(id) => {
          const indice = evolucoesPendentesVisiveis.findIndex(
            (item) => item.id === id,
          );
          const proxima =
            evolucoesPendentesVisiveis[indice + 1] ||
            evolucoesPendentesVisiveis.find((item) => item.id !== id) ||
            null;
          setEvolucoesPendentesResolvidas((atuais) => [...atuais, id]);
          setEvolucaoPendenteSelecionada(proxima?.id || null);
        }}
      />

      {fotoAberta ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/90 p-3 backdrop-blur-sm sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Foto ${fotoAberta.titulo}`}
          onClick={() => setFotoAberta(null)}
        >
          <div
            className="relative flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-slate-950 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/10 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <p className="break-words font-semibold text-white">{fotoAberta.titulo}</p>
                <p className="mt-1 text-xs text-slate-300">
                  {fotoAberta.tipo} • {formatarData(fotoAberta.dataRegistro)}
                  {fotoAberta.procedimento ? ` • ${fotoAberta.procedimento}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <BotaoBaixarFoto
                  url={
                    fotoAberta.armazenamento === "GOOGLE_DRIVE"
                      ? `/api/clientes/fotos/${fotoAberta.id}/arquivo?download=1`
                      : fotoAberta.url
                  }
                  nomeArquivo={fotoAberta.nomeArquivo}
                  titulo={fotoAberta.titulo}
                  variante="ampliada"
                />

                <button
                  type="button"
                  onClick={() => setFotoAberta(null)}
                  className="flex size-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
                  aria-label="Fechar foto"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-black p-2 sm:p-4">
              <ImagemDaFoto
                key={fotoAberta.id}
                src={fotoAberta.url}
                alt={fotoAberta.titulo}
                className="max-h-[78vh] max-w-full object-contain"
              />
            </div>

            {fotoAberta.descricao ? (
              <p className="border-t border-white/10 px-4 py-3 text-sm leading-6 text-slate-200 sm:px-5">
                {fotoAberta.descricao}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function EmptyState({
  icon: Icon,
  title,
  text,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
}) {
  return (
    <div className="col-span-full rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center dark:border-white/10 dark:bg-white/[0.025] sm:p-8">
      <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200 dark:bg-white/[0.06] dark:text-slate-500 dark:ring-white/10">
        <Icon size={20} />
      </div>

      <h3 className="mt-4 font-semibold text-slate-900 dark:text-white">
        {title}
      </h3>

      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500 dark:text-slate-400">
        {text}
      </p>
    </div>
  );
}
