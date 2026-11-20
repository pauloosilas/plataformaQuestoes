"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";

type Discipline = { name: string; subitems: string[] };
type ExistingTopic = { key: string; title: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const exampleJson = `{
  "topics": {
    "colocacao_pronominal": {
      "title": "Colocação Pronominal",
      "questions": [
        {
          "question": "Assinale a alternativa correta.",
          "options": ["A - primeira alternativa", "B - segunda alternativa", "C - terceira alternativa", "D - quarta alternativa", "E - quinta alternativa"],
          "correct": 1,
          "explanation": "Explique por que a alternativa está correta."
        }
      ]
    }
  }
}`;

function makeTopicKey(title: string) {
  return title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

export default function QuestionManager({ disciplines }: { disciplines: Discipline[] }) {
  const [disciplineName, setDisciplineName] = useState(disciplines[0]?.name ?? "");
  const [subitem, setSubitem] = useState("");
  const [topicsJson, setTopicsJson] = useState(exampleJson);
  const [topicTitle, setTopicTitle] = useState("");
  const [topicKey, setTopicKey] = useState("");
  const [selectedTopicKey, setSelectedTopicKey] = useState("");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", "", "", "", ""]);
  const [correct, setCorrect] = useState(0);
  const [explanation, setExplanation] = useState("");
  const [existingTopics, setExistingTopics] = useState<ExistingTopic[]>([]);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [topicsError, setTopicsError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const selectedDiscipline = useMemo(() => disciplines.find((discipline) => discipline.name === disciplineName), [disciplines, disciplineName]);

  useEffect(() => {
    if (!disciplineName || (selectedDiscipline?.subitems.length && !subitem)) {
      setExistingTopics([]);
      setTopicsLoading(false);
      setTopicsError("");
      return;
    }
    const controller = new AbortController();
    async function loadTopics() {
      setTopicsLoading(true);
      setTopicsError("");
      try {
        const params = new URLSearchParams({ discipline: disciplineName, subitem });
        const response = await fetch(`/api/questions?${params.toString()}`, { signal: controller.signal });
        const result = (await response.json()) as { topics?: ExistingTopic[]; message?: string };
        if (!response.ok) throw new Error(result.message ?? "Não foi possível carregar os assuntos cadastrados.");
        setExistingTopics(result.topics ?? []);
      } catch (loadError) {
        if (controller.signal.aborted) return;
        setExistingTopics([]);
        setTopicsError(loadError instanceof Error ? loadError.message : "Não foi possível carregar os assuntos cadastrados.");
      } finally {
        if (!controller.signal.aborted) setTopicsLoading(false);
      }
    }
    void loadTopics();
    return () => controller.abort();
  }, [disciplineName, selectedDiscipline, subitem]);

  function chooseTopic(topic: ExistingTopic) {
    try {
      const parsed: unknown = JSON.parse(topicsJson);
      if (!isRecord(parsed) || !isRecord(parsed.topics)) {
        throw new Error("O JSON precisa conter um objeto “topics” válido para atualizar a chave do assunto.");
      }

      const currentTopics = parsed.topics;
      const nextTopics = { ...currentTopics };
      const sourceKey = selectedTopicKey in currentTopics
        ? selectedTopicKey
        : Object.keys(currentTopics)[0];
      const targetTopic = currentTopics[topic.key];

      if (isRecord(targetTopic)) {
        nextTopics[topic.key] = { ...targetTopic, title: topic.title };
      } else if (sourceKey && isRecord(currentTopics[sourceKey])) {
        const sourceTopic = currentTopics[sourceKey];
        if (sourceKey !== topic.key) delete nextTopics[sourceKey];
        nextTopics[topic.key] = { ...sourceTopic, title: topic.title };
      } else {
        nextTopics[topic.key] = { title: topic.title, questions: [] };
      }

      setTopicsJson(JSON.stringify({ ...parsed, topics: nextTopics }, null, 2));
      setSelectedTopicKey(topic.key);
      setTopicTitle(topic.title);
      setTopicKey(topic.key);
      setError(false);
      setMessage("");
    } catch (selectionError) {
      setError(true);
      setMessage(selectionError instanceof Error ? selectionError.message : "Não foi possível atualizar o JSON. Confira se ele está válido.");
    }
  }

  async function handleBulkSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setSaving(true);
    try {
      const response = await fetch("/api/questions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ discipline: disciplineName, subitem, topicsJson }) });
      const result = (await response.json()) as { message?: string };
      setError(!response.ok);
      setMessage(result.message ?? "Não foi possível salvar as questões.");
      if (response.ok) {
        const parsed = JSON.parse(topicsJson) as { topics?: Record<string, { title?: string }> };
        setExistingTopics((current) => {
          const merged = new Map(current.map((topic) => [topic.key, topic]));
          Object.entries(parsed.topics ?? {}).forEach(([key, topic]) => { if (typeof topic.title === "string") merged.set(key, { key, title: topic.title }); });
          return [...merged.values()].sort((left, right) => left.title.localeCompare(right.title, "pt-BR"));
        });
      }
    } catch {
      setError(true);
      setMessage("Não foi possível salvar. Confira se o JSON está válido e tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  function resetQuestion() {
    setQuestion("");
    setOptions(["", "", "", "", ""]);
    setCorrect(0);
    setExplanation("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const filledOptions = options.map((option, index) => ({ option: option.trim(), index })).filter(({ option }) => option);
    if (filledOptions.length < 2) {
      setError(true);
      setMessage("Preencha pelo menos duas alternativas.");
      return;
    }
    const correctIndex = filledOptions.findIndex(({ index }) => index === correct);
    if (correctIndex < 0) {
      setError(true);
      setMessage("Marque como correta uma alternativa preenchida.");
      return;
    }
    const key = selectedTopicKey || makeTopicKey(topicTitle);
    if (!key) {
      setError(true);
      setMessage("Informe um assunto com letras e números para gerar a chave.");
      return;
    }
    const topicsJson = JSON.stringify({ topics: { [key]: { title: topicTitle.trim(), questions: [{ question: question.trim(), options: filledOptions.map(({ option }) => option), correct: correctIndex, explanation: explanation.trim() }] } } });
    setSaving(true);
    try {
      const response = await fetch("/api/questions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ discipline: disciplineName, subitem, topicsJson }) });
      const result = (await response.json()) as { message?: string };
      setError(!response.ok);
      setMessage(result.message ?? "Não foi possível cadastrar a questão.");
      if (response.ok) {
        setTopicKey(key);
        setSelectedTopicKey(key);
        setExistingTopics((current) => {
          const merged = new Map(current.map((topic) => [topic.key, topic]));
          merged.set(key, { key, title: topicTitle.trim() });
          return [...merged.values()].sort((left, right) => left.title.localeCompare(right.title, "pt-BR"));
        });
        resetQuestion();
      }
    } catch {
      setError(true);
      setMessage("Não foi possível conectar ao servidor. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="manager-page question-manager-page">
      <header className="manager-topbar">
        <Link className="manager-brand" href="/"><span>✳</span> Trilha <small>ESTUDOS</small></Link>
        <div className="manager-header-actions"><Link className="manager-back" href="/disciplinas">＋ <span>Disciplinas</span></Link><Link className="manager-back" href="/">← <span>Voltar ao painel</span></Link></div>
      </header>
      <div className="manager-content question-manager-content">
        <div className="eyebrow"><span className="eyebrow-dot" /> MONTE SEU BANCO DE QUESTÕES</div>
        <div className="manager-heading"><div><h1>Cadastrar questões</h1><p>Use o formulário ou importe um lote em JSON.</p></div><span className="manager-heading-mark">✳</span></div>
        <section className="manager-card question-manager-card">
          <div className="manager-card-heading"><span className="manager-card-icon">✦</span><div><h2>Organização das questões</h2><p>Escolha a disciplina, o subitem e o assunto.</p></div></div>
          <div className="question-target-grid">
            <div className="question-field"><label htmlFor="question-discipline">Disciplina <span>obrigatória</span></label><select id="question-discipline" value={disciplineName} onChange={(event) => { setDisciplineName(event.target.value); setSubitem(""); setSelectedTopicKey(""); setTopicTitle(""); setTopicKey(""); }} required><option value="" disabled>Selecione uma disciplina</option>{disciplines.map((discipline) => <option key={discipline.name} value={discipline.name}>{discipline.name}</option>)}</select></div>
            {selectedDiscipline?.subitems.length ? <div className="question-field"><label htmlFor="question-subitem">Subitem <span>obrigatório</span></label><select id="question-subitem" value={subitem} onChange={(event) => { setSubitem(event.target.value); setSelectedTopicKey(""); setTopicTitle(""); setTopicKey(""); }} required><option value="" disabled>Selecione um subitem</option>{selectedDiscipline.subitems.map((item) => <option key={item} value={item}>{item}</option>)}</select></div> : <div className="question-target-note"><span>✦</span><p>Esta disciplina não tem subitens. A questão será associada diretamente a ela.</p></div>}
          </div>
          {selectedDiscipline && (!selectedDiscipline.subitems.length || subitem) && <section className="existing-topics-picker" aria-labelledby="existing-topics-title"><div className="existing-topics-heading"><div><h3 id="existing-topics-title">Assuntos cadastrados</h3><p>Escolha um assunto existente ou informe um novo abaixo.</p></div>{!topicsLoading && <span>{existingTopics.length}</span>}</div>{topicsLoading ? <p className="existing-topics-feedback" role="status">Carregando assuntos...</p> : topicsError ? <p className="existing-topics-feedback existing-topics-error" role="alert">{topicsError}</p> : existingTopics.length ? <div className="existing-topics-list">{existingTopics.map((topic) => <button type="button" key={topic.key} className={`existing-topic-button ${selectedTopicKey === topic.key ? "existing-topic-selected" : ""}`} aria-pressed={selectedTopicKey === topic.key} onClick={() => chooseTopic(topic)}><strong>{topic.title}</strong><code>{topic.key}</code></button>)}</div> : <p className="existing-topics-feedback">Nenhum assunto cadastrado para esta seleção.</p>}</section>}
        </section>
        <section className="manager-card question-manager-card bulk-question-card">
          <div className="manager-card-heading"><span className="manager-card-icon">↥</span><div><h2>Cadastro em lote por JSON</h2><p>Importe vários assuntos e questões em um único envio.</p></div></div>
          <form className="manager-form question-form" onSubmit={handleBulkSubmit}>
            <label htmlFor="questions-json">Assuntos e questões <span>JSON</span></label>
            <textarea id="questions-json" className="questions-json-input" value={topicsJson} onChange={(event) => setTopicsJson(event.target.value)} spellCheck={false} required aria-describedby="questions-json-hint" />
            <small id="questions-json-hint" className="field-hint">Cole um objeto no formato <code>{'{ "topics": { ... } }'}</code>. O campo <code>correct</code> usa índice começando em zero: <code>0</code> é a primeira alternativa.</small>
            {message && <div className={`manager-message ${error ? "manager-error" : "manager-success"}`} role={error ? "alert" : "status"}>{message}</div>}
            <button className="manager-submit" type="submit" disabled={saving || !disciplines.length || !disciplineName || Boolean(selectedDiscipline?.subitems.length && !subitem)}>{saving ? "Salvando lote..." : "Salvar questões do lote"}<span>→</span></button>
          </form>
          <details className="question-format-details"><summary>Ver exemplo do formato JSON</summary><pre>{exampleJson}</pre></details>
        </section>
        <section className="manager-card question-manager-card">
          <div className="manager-card-heading"><span className="manager-card-icon">＋</span><div><h2>Nova questão</h2><p>Os campos “Enunciado” e “Explicação” são obrigatórios.</p></div></div>
          <form className="manager-form question-form" onSubmit={handleSubmit}>
            <div className="question-field"><label htmlFor="topic-title">Assunto <span>para organizar a questão</span></label><input id="topic-title" value={topicTitle} onChange={(event) => { setTopicTitle(event.target.value); setSelectedTopicKey(""); setTopicKey(makeTopicKey(event.target.value)); }} placeholder="Ex.: Colocação Pronominal" required minLength={2} maxLength={120} /><small className="field-hint">Chave gerada automaticamente: <code>{topicKey || "nome_do_assunto"}</code></small></div>
            <div className="question-field"><label htmlFor="question-text">Enunciado <span>obrigatório</span></label><textarea id="question-text" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Digite o enunciado da questão" required minLength={2} maxLength={20000} rows={4} /></div>
            <fieldset className="question-options"><legend>Alternativas <span>preencha pelo menos duas</span></legend>{options.map((option, index) => <div className="question-option-row" key={index}><label htmlFor={`option-${index}`}>{String.fromCharCode(65 + index)}</label><input id={`option-${index}`} value={option} onChange={(event) => setOptions((current) => current.map((value, optionIndex) => optionIndex === index ? event.target.value : value))} placeholder={`Alternativa ${String.fromCharCode(65 + index)}`} maxLength={5000} /><label className="question-correct-choice"><input type="radio" name="correct-option" checked={correct === index} onChange={() => setCorrect(index)} /> Correta</label></div>)}</fieldset>
            <div className="question-field"><label htmlFor="question-explanation">Explicação <span>obrigatória</span></label><textarea id="question-explanation" value={explanation} onChange={(event) => setExplanation(event.target.value)} placeholder="Explique por que a alternativa marcada está correta" required maxLength={30000} rows={3} /></div>
            {message && <div className={`manager-message ${error ? "manager-error" : "manager-success"}`} role={error ? "alert" : "status"}>{message}</div>}
            <button className="manager-submit" type="submit" disabled={saving || !disciplines.length || !disciplineName || Boolean(selectedDiscipline?.subitems.length && !subitem)}>{saving ? "Cadastrando..." : "Cadastrar questão"}<span>→</span></button>
          </form>
        </section>
        <div className="manager-note question-manager-note"><span>✦</span><p>A questão será adicionada ao assunto selecionado. Se criar um assunto novo, ele será incluído automaticamente nesta disciplina.</p></div>
        <footer className="page-footer"><span>Feito para aprender com leveza.</span><span>UM DIA DE CADA VEZ <span className="footer-spark">✳</span></span></footer>
      </div>
    </main>
  );
}
