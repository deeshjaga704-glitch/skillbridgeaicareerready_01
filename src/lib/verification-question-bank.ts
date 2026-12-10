export type VerificationQuestionDifficulty = "intermediate" | "advanced" | "senior-bar";
export type VerificationQuestionType = "code-trace" | "bug-diagnosis" | "architecture-tradeoff";

export type VerificationBankQuestion = {
  id: string;
  skill: string;
  domain: string;
  difficulty: VerificationQuestionDifficulty;
  type: VerificationQuestionType;
  prompt: string;
  codeSnippet?: string;
  options: string[];
  correctIndex: number;
  explanation: string;
};

type QuestionDefinition = Omit<VerificationBankQuestion, "options"> & {
  options: string[];
};

const OPTION_CONTEXT_TERMS = [
  "inputs",
  "workload",
  "ownership",
  "lifecycle",
  "failure",
  "scale",
  "runtime",
  "latency",
  "boundary",
  "contract",
];

function addContextToLength(option: string, minimumLength: number, offset: number): string {
  const prefix = " (context: ";
  const contexts: string[] = [];
  let length = option.length + prefix.length + 2;

  while (length < minimumLength) {
    if (contexts.length > 0) length += 2;
    const context = OPTION_CONTEXT_TERMS[(offset + contexts.length) % OPTION_CONTEXT_TERMS.length];
    contexts.push(context);
    length += context.length;
  }

  return `${option}${prefix}${contexts.join(", ")}).`;
}

function balanceOptionLengths(options: string[], correctIndex: number): string[] {
  // Context framing equalizes option lengths without altering their answer claims.
  const contextPrefixLength = " (context: ".length + 2;
  const minimumLength = Math.max(
    115,
    Math.max(...options.map((option) => option.length)) + contextPrefixLength + 1,
  );
  const balanced = options.map((option, index) =>
    addContextToLength(option.trim(), minimumLength, index),
  );
  const correctLength = balanced[correctIndex].length;

  return balanced.map((option, index) =>
    index === correctIndex
      ? option
      : addContextToLength(
          options[index].trim(),
          Math.max(minimumLength, correctLength + 1),
          index + correctIndex + 1,
        ),
  );
}

function question(definition: QuestionDefinition): VerificationBankQuestion {
  if (
    definition.options.length !== 4 ||
    definition.correctIndex < 0 ||
    definition.correctIndex > 3
  ) {
    throw new Error(`Invalid verification question definition: ${definition.id}`);
  }
  return {
    ...definition,
    options: balanceOptionLengths(definition.options, definition.correctIndex),
  };
}

const PYTHON = "Python";
const ML = "Machine Learning";
const SQL = "SQL";
const TS_REACT = "TypeScript / React";
const SYSTEM_DESIGN = "System Design / APIs";
const DATA_STRUCTURES = "Data Structures";
const JAVASCRIPT = "JavaScript";
const DOCKER = "Docker";
const DEVOPS_CLOUD = "DevOps / Cloud";

const CURATED_VERIFICATION_QUESTION_BANK: readonly VerificationBankQuestion[] = [
  // Python — data model and memory.
  question({
    id: "python-mutable-default",
    skill: PYTHON,
    domain: "Data Model & Memory",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt: "A request builder accumulates filters between calls. What is the root cause?",
    codeSnippet: "def build(filters=[]):\n    filters.append('active')\n    return filters",
    options: [
      "The default list is created once and reused across calls",
      "Python copies default lists before each call",
      "append returns the old list",
      "Function defaults are evaluated after each call",
    ],
    correctIndex: 0,
    explanation:
      "Default expressions are evaluated once when the function is defined. The same list survives across requests, which can leak one caller's state into another. Use `None` as the default and create a fresh list inside the function.",
  }),
  question({
    id: "python-late-binding-closure",
    skill: PYTHON,
    domain: "Data Model & Memory",
    difficulty: "advanced",
    type: "code-trace",
    prompt: "What do these callbacks print when invoked after the loop?",
    codeSnippet: "callbacks = [lambda: i for i in range(3)]\nprint([fn() for fn in callbacks])",
    options: ["[0, 1, 2]", "[2, 2, 2]", "[1, 1, 1]", "NameError"],
    correctIndex: 1,
    explanation:
      "Closures capture the variable binding, not its value at each iteration, so all callbacks read the final `i`. Bind the current value in a default argument or use a small factory when building deferred callbacks.",
  }),
  question({
    id: "python-slots-dynamic-attributes",
    skill: PYTHON,
    domain: "Data Model & Memory",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A high-volume record class adds `__slots__`. What compatibility change should callers expect?",
    codeSnippet: "class Record:\n    __slots__ = ('id', 'status')",
    options: [
      "Instances cannot normally accept undeclared attributes",
      "Instances become immutable and their declared fields cannot change",
      "The class becomes thread-safe",
      "All instances share one dictionary of field values",
    ],
    correctIndex: 0,
    explanation:
      "`__slots__` reserves storage for declared attributes and omits the per-instance `__dict__` unless one is explicitly included. This can reduce memory for many instances, but callers that attach ad-hoc attributes may break; it does not make instances immutable or thread-safe.",
  }),
  question({
    id: "python-shallow-copy-alias",
    skill: PYTHON,
    domain: "Data Model & Memory",
    difficulty: "intermediate",
    type: "code-trace",
    prompt: "After this shallow copy, what is `copied['tags']`?",
    codeSnippet:
      "original = {'tags': ['api']}\ncopied = original.copy()\noriginal['tags'].append('db')",
    options: ["['api']", "['api', 'db']", "None", "The copy raises TypeError"],
    correctIndex: 1,
    explanation:
      "A shallow copy creates a new outer dictionary but reuses references to nested values. Both dictionaries still point to the same list. Copy nested mutable objects when isolation is required, and avoid indiscriminate deep copies of resource-heavy graphs.",
  }),
  question({
    id: "python-deepcopy-resource",
    skill: PYTHON,
    domain: "Data Model & Memory",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A configuration graph contains locks, sockets, and shared caches. Which copy strategy is safest?",
    options: [
      "Deep-copy the entire graph and assume every resource supports it",
      "Define an explicit copy of mutable configuration while retaining or recreating resources deliberately",
      "Use `dict(config)` because it recursively copies every value",
      "Serialize the graph with `pickle` for every request",
    ],
    correctIndex: 1,
    explanation:
      "Deep copy may fail on locks and sockets, duplicate objects whose identity is meaningful, or copy far more state than intended. Define the ownership boundary: copy mutable configuration, share immutable/cache services deliberately, and recreate connection-like resources through their lifecycle manager.",
  }),
  question({
    id: "python-unhashable-nested-tuple",
    skill: PYTHON,
    domain: "Data Model & Memory",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt: "Why does using this tuple as a dictionary key raise `TypeError`?",
    codeSnippet: "key = ('tenant-7', ['read', 'write'])\ncache[key] = result",
    options: [
      "The tuple contains a mutable list, so it is not hashable",
      "Tuples cannot be dictionary keys",
      "Strings and lists cannot appear in the same tuple",
      "Dictionary keys must be integers",
    ],
    correctIndex: 0,
    explanation:
      "A tuple is hashable only when every contained value is hashable. The nested list is mutable and unhashable, so Python cannot produce a stable hash. Use a tuple or frozenset for the nested permissions if their semantics permit it.",
  }),
  question({
    id: "python-reference-cycle-gc",
    skill: PYTHON,
    domain: "Data Model & Memory",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A long-lived worker builds parent-child objects that reference each other. Which statement is accurate?",
    options: [
      "Reference counting alone always frees the cycle immediately",
      "Python's cyclic collector can reclaim unreachable cycles, but prompt cleanup of external resources still needs explicit ownership",
      "The cycle permanently prevents all objects from being collected",
      "Calling `gc.collect()` is required after every request",
    ],
    correctIndex: 1,
    explanation:
      "Reference counting cannot reclaim a cycle whose members keep each other's counts nonzero, but Python's cyclic garbage collector can find unreachable cycles. Collection timing is not a resource-management contract: close files, sockets, and transactions explicitly with context managers.",
  }),

  // Python — streaming, generators, and complexity.
  question({
    id: "python-generator-memory",
    skill: PYTHON,
    domain: "Streaming, Generators & Complexity",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A job processes a multi-gigabyte newline-delimited file once. Why prefer an iterator pipeline?",
    options: [
      "It can process records incrementally instead of materializing the full result list",
      "Generators make each Python operation constant-time",
      "A generator automatically parallelizes file parsing",
      "A generator permanently caches every yielded record",
    ],
    correctIndex: 0,
    explanation:
      "A generator keeps its execution state and yields values on demand, so peak memory can stay bounded by the current record and downstream buffers. It does not improve the asymptotic work or provide parallelism, and consumers should still bound queues and batches.",
  }),
  question({
    id: "python-yield-cursor-state",
    skill: PYTHON,
    domain: "Streaming, Generators & Complexity",
    difficulty: "intermediate",
    type: "code-trace",
    prompt: "What does the second `next()` return?",
    codeSnippet: "def ids():\n    yield 'a'\n    yield 'b'\nstream = ids()\nnext(stream)",
    options: ["'a'", "'b'", "None", "StopIteration"],
    correctIndex: 1,
    explanation:
      "A generator suspends at each `yield` and resumes from that point on the next request. The first call consumed `'a'`; the second resumes and yields `'b'`. A generator is one-pass state, so create a new iterator if a pipeline must be replayed.",
  }),
  question({
    id: "python-lru-cache-method-retention",
    skill: PYTHON,
    domain: "Streaming, Generators & Complexity",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A service's instances remain reachable after requests. What can explain this when a cached method is used?",
    codeSnippet:
      "from functools import lru_cache\nclass Service:\n    @lru_cache(maxsize=None)\n    def lookup(self, key): ...",
    options: [
      "The function-level cache keys calls by `self` and can retain instances until eviction or cache clearing",
      "The decorator converts instances into weak references",
      "The method cache is automatically scoped to each request",
      "Caching a method disables garbage collection globally",
    ],
    correctIndex: 0,
    explanation:
      "`lru_cache` stores arguments and results; for a bound method, `self` participates in the cache key. An unbounded cache can therefore retain each instance and its result graph. Bound the cache, clear it at a lifecycle boundary, or use an instance-owned cache with explicit lifetime.",
  }),
  question({
    id: "python-membership-list-quadratic",
    skill: PYTHON,
    domain: "Streaming, Generators & Complexity",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt: "Why can this deduplication become quadratic for large inputs?",
    codeSnippet:
      "unique = []\nfor item in items:\n    if item not in unique:\n        unique.append(item)",
    options: [
      "Each membership check scans the growing list; use a set alongside output when order matters",
      "append is O(n) for every Python list",
      "The loop creates a generator for each item",
      "List membership is always O(1)",
    ],
    correctIndex: 0,
    explanation:
      "List membership is linear, and repeating it for n distinct items performs roughly 1+2+…+n comparisons. Maintain a hash set for membership and a list for stable output order, while accounting for the memory cost and requiring hashable keys.",
  }),
  question({
    id: "python-string-concatenation-loop",
    skill: PYTHON,
    domain: "Streaming, Generators & Complexity",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A large report is assembled in a loop. Which change avoids repeated growing-string copies?",
    codeSnippet: "text = ''\nfor part in parts:\n    text += render(part)",
    options: [
      "Append fragments to a list and join once, or stream them to the destination",
      "Call `str(text)` after every append",
      "Use a tuple instead of a string",
      "Add a sleep between concatenations",
    ],
    correctIndex: 0,
    explanation:
      "Repeated immutable-string concatenation can copy the accumulated prefix each time, creating quadratic work and high temporary allocation. Collect fragments and join once, or stream to a file/socket when the final string need not be resident in memory.",
  }),
  question({
    id: "python-generator-finally-close",
    skill: PYTHON,
    domain: "Streaming, Generators & Complexity",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt: "A consumer stops early. How should a generator release a resource it owns?",
    codeSnippet:
      "def rows(path):\n    with open(path) as source:\n        for line in source:\n            yield line",
    options: [
      "Keep resource acquisition inside a context manager and ensure the generator is closed when abandoned",
      "Assume the consumer will always exhaust the generator",
      "Move `open()` to a module-level global",
      "Catch every exception and leave the file open for reuse",
    ],
    correctIndex: 0,
    explanation:
      "The `with` block runs its cleanup when iteration completes or the generator is closed. Early-abandoned generators may stay alive while referenced, so callers that own iteration should close them or use a context-managed iterator. Avoid relying on garbage-collection timing for file descriptors.",
  }),

  // Python — concurrency, asyncio, and runtime.
  question({
    id: "python-executor-workload",
    skill: PYTHON,
    domain: "Concurrency, asyncio & Runtime",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A service runs blocking network SDK calls and CPU-heavy image transforms. Which execution plan is most appropriate?",
    options: [
      "Use threads for blocking I/O and processes for CPU work when profiling justifies the isolation cost",
      "Run both synchronously on the event loop",
      "Use one process per network request and one thread per CPU core",
      "Replace every operation with `asyncio.sleep(0)`",
    ],
    correctIndex: 0,
    explanation:
      "Threads can overlap blocking I/O while sharing memory; processes can use multiple cores for CPU-heavy Python work but add serialization and startup costs. `asyncio` is effective for cooperative nonblocking I/O, not a way to make blocking calls or CPU work nonblocking.",
  }),
  question({
    id: "python-blocking-event-loop",
    skill: PYTHON,
    domain: "Concurrency, asyncio & Runtime",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "All requests stall while a coroutine waits on a synchronous SDK call. What is the likely fix?",
    codeSnippet: "async def fetch_report():\n    return requests.get(REPORT_URL).json()",
    options: [
      "Use an async client or offload the blocking call to a thread",
      "Add `await` before `requests.get`",
      "Increase the event-loop tick rate",
      "Catch `TimeoutError` around the synchronous call",
    ],
    correctIndex: 0,
    explanation:
      "The synchronous request blocks the event-loop thread, preventing unrelated tasks from running. Use an asynchronous client or `asyncio.to_thread` for a blocking I/O library, with explicit timeout and cancellation behavior. `await` cannot make a synchronous function cooperative.",
  }),
  question({
    id: "python-asyncclient-pool",
    skill: PYTHON,
    domain: "Concurrency, asyncio & Runtime",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A FastAPI endpoint creates a new `AsyncClient` for every outbound call. What production concern matters most?",
    options: [
      "Repeated clients discard connection pooling and can increase handshakes and socket churn",
      "Async clients cannot reuse HTTP connections",
      "A shared client makes every request sequential",
      "Creating a client per call guarantees lower latency",
    ],
    correctIndex: 0,
    explanation:
      "A long-lived client can reuse pooled connections and centralize limits/timeouts, reducing handshake and socket overhead. Scope it to the application lifecycle, close it on shutdown, and configure pool limits so concurrency does not overload dependencies.",
  }),
  question({
    id: "python-asyncio-cancellation",
    skill: PYTHON,
    domain: "Concurrency, asyncio & Runtime",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A request never cancels because the coroutine catches every exception. What change preserves cancellation?",
    codeSnippet: "try:\n    await do_work()\nexcept:\n    return fallback()",
    options: [
      "Catch expected exceptions explicitly and re-raise `asyncio.CancelledError` when cleanup is done",
      "Catch `BaseException` and return success",
      "Disable task cancellation for the process",
      "Replace the await with a busy loop",
    ],
    correctIndex: 0,
    explanation:
      "Cancellation is a control signal used for shutdown, timeouts, and client disconnects; a broad handler can swallow it and keep work alive. Catch only expected failures, perform bounded cleanup in `finally`, and propagate cancellation rather than converting it into success.",
  }),
  question({
    id: "python-free-threaded-extension",
    skill: PYTHON,
    domain: "Concurrency, asyncio & Runtime",
    difficulty: "senior-bar",
    type: "architecture-tradeoff",
    prompt:
      "A deployment opts into a free-threaded CPython build, but one native extension is not free-threading-safe. What should the service expect?",
    options: [
      "The extension may require a GIL-enabled fallback or reject the build; verify support and benchmark the actual deployment",
      "The interpreter automatically makes every C extension thread-safe",
      "The extension's C code is ignored and replaced with Python",
      "Free-threaded builds guarantee faster performance for every workload",
    ],
    correctIndex: 0,
    explanation:
      "Free-threaded CPython is an optional runtime configuration, and native extensions must declare and implement compatible behavior. Unsupported extensions can require the GIL or prevent use of that mode. Test the exact dependency set and workload; removing the GIL is not a universal speed guarantee.",
  }),
  question({
    id: "python-taskgroup-failure",
    skill: PYTHON,
    domain: "Concurrency, asyncio & Runtime",
    difficulty: "senior-bar",
    type: "architecture-tradeoff",
    prompt:
      "Several independent downstream reads must either finish together or be cancelled together. Which modern asyncio primitive fits?",
    options: [
      "`asyncio.TaskGroup` for structured task lifetime and coordinated failure",
      "Untracked `create_task` calls with no references",
      "A global list of task objects that is never awaited",
      "A thread lock around every `await`",
    ],
    correctIndex: 0,
    explanation:
      "A `TaskGroup` scopes child tasks to a lexical block, waits for them, and coordinates cancellation and exception propagation when one fails. This makes request lifetime explicit and reduces orphan work; still apply per-call timeouts and handle grouped failures deliberately.",
  }),

  // Python — production engineering and reliability.
  question({
    id: "python-wraps-decorator",
    skill: PYTHON,
    domain: "Production Engineering & Reliability",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt: "A tracing decorator breaks dependency injection and stack traces. What should it add?",
    codeSnippet:
      "def trace(fn):\n    def wrapper(*args, **kwargs):\n        return fn(*args, **kwargs)\n    return wrapper",
    options: [
      "`@functools.wraps(fn)` so metadata and introspection follow the wrapped callable",
      "`@staticmethod` on every wrapper",
      "A broad `except: pass`",
      "A default mutable argument on `wrapper`",
    ],
    correctIndex: 0,
    explanation:
      "`functools.wraps` copies key metadata and sets `__wrapped__`, supporting introspection, documentation, and frameworks that inspect function signatures. It does not alter runtime error semantics; decorators should also preserve exceptions and cleanup behavior.",
  }),
  question({
    id: "python-decorator-finally",
    skill: PYTHON,
    domain: "Production Engineering & Reliability",
    difficulty: "advanced",
    type: "code-trace",
    prompt: "What does the decorated function return if `fn()` returns 7?",
    codeSnippet:
      "def wrapper(fn):\n    def run():\n        try:\n            return fn()\n        finally:\n            record_metric()\n    return run",
    options: [
      "7, after recording the metric",
      "None",
      "The metric value",
      "It always raises `RuntimeError`",
    ],
    correctIndex: 0,
    explanation:
      "A `finally` block that completes normally runs before the pending return is delivered and does not replace it. The metric should be best-effort or designed not to mask the application result; if cleanup itself raises, that exception can replace the original outcome.",
  }),
  question({
    id: "python-finally-return-override",
    skill: PYTHON,
    domain: "Production Engineering & Reliability",
    difficulty: "advanced",
    type: "code-trace",
    prompt: "What value is returned?",
    codeSnippet:
      "def status():\n    try:\n        return 'ok'\n    finally:\n        return 'unknown'",
    options: ["'ok'", "'unknown'", "None", "SyntaxError"],
    correctIndex: 1,
    explanation:
      "A `return` executed in `finally` overrides a pending return or exception. This can silently erase successful results and failures, so production cleanup blocks should normally avoid returning or raising unless overriding is intentional.",
  }),
  question({
    id: "python-contextmanager-suppression",
    skill: PYTHON,
    domain: "Production Engineering & Reliability",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A transaction context manager must roll back and preserve the original exception. Which behavior is correct?",
    codeSnippet:
      "@contextmanager\ndef transaction():\n    begin()\n    try:\n        yield\n    except Exception:\n        rollback()\n        raise\n    else:\n        commit()",
    options: [
      "Re-raise after rollback; suppress only exceptions explicitly documented as recoverable",
      "Return from the `except` block to make rollback automatic",
      "Catch `BaseException` and always commit",
      "Call `yield` a second time after rollback",
    ],
    correctIndex: 0,
    explanation:
      "The exception raised by the body is thrown back into the generator at `yield`. Re-raising preserves failure visibility while allowing rollback. A context manager suppresses an exception only when it intentionally handles it and exits the generator normally; transaction failures should not become success-shaped results.",
  }),
  question({
    id: "python-pydantic-boundary",
    skill: PYTHON,
    domain: "Production Engineering & Reliability",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "Where should a Pydantic request model validate untrusted API payloads?",
    options: [
      "At the service boundary, with explicit coercion/strictness and useful validation errors",
      "Only after the data has been written to the database",
      "In a background task after returning success",
      "Only in a client-side form",
    ],
    correctIndex: 0,
    explanation:
      "Boundary validation establishes a typed contract before business logic or persistence consumes input. Choose strictness intentionally—coercion can be convenient but surprising—and map validation failures to safe client errors without leaking secrets or internal stack traces.",
  }),
  question({
    id: "python-cancellederror-bare-except",
    skill: PYTHON,
    domain: "Production Engineering & Reliability",
    difficulty: "senior-bar",
    type: "bug-diagnosis",
    prompt:
      "A background task ignores shutdown after `except:` was added around an awaited call. Why?",
    codeSnippet: "try:\n    await poll()\nexcept:\n    log.warning('poll failed')",
    options: [
      "A bare handler can catch `asyncio.CancelledError`, swallowing the task's cancellation signal",
      "Cancellation is delivered only to synchronous code",
      "Logging disables event-loop cancellation",
      "The `await` automatically retries forever",
    ],
    correctIndex: 0,
    explanation:
      "A bare `except` catches `BaseException` subclasses, including `asyncio.CancelledError` in current Python. Swallowing cancellation can prevent shutdown and leak work. Catch expected operational exceptions and let cancellation propagate after any bounded cleanup.",
  }),
  question({
    id: "python-exception-taxonomy",
    skill: PYTHON,
    domain: "Production Engineering & Reliability",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A worker should retry a transient network timeout but fail fast on malformed input. What is the best design?",
    options: [
      "Use distinct exception types or predicates so retry policy targets only transient failures",
      "Retry every exception indefinitely",
      "Convert every exception into an empty successful result",
      "Catch `BaseException` around the entire worker",
    ],
    correctIndex: 0,
    explanation:
      "Retryability is a property of the failure, not of the fact that an exception occurred. Separate transient transport/service errors from validation and programming failures, then apply bounded retries, timeouts, observability, and a terminal error path.",
  }),

  // Python — current AI backends, data pipelines, and scale.
  question({
    id: "python-sse-backpressure",
    skill: PYTHON,
    domain: "AI Backends, Data Pipelines & Scale",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "An async API streams model tokens to browsers using SSE. Which design best handles slow clients?",
    options: [
      "Use bounded buffering, propagate disconnect cancellation upstream, and close the stream cleanly",
      "Buffer the full generated response in memory before sending it",
      "Ignore client disconnects and keep every model request running",
      "Create one unbounded task per token",
    ],
    correctIndex: 0,
    explanation:
      "Streaming reduces time-to-first-token and memory, but it introduces backpressure and lifecycle obligations. Bound queues, detect disconnects, cancel upstream generation where supported, emit protocol-safe events, and release provider connections even on cancellation.",
  }),
  question({
    id: "python-rate-limit-jitter",
    skill: PYTHON,
    domain: "AI Backends, Data Pipelines & Scale",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "An AI provider returns HTTP 429 during a burst. Which retry policy is safest?",
    options: [
      "Use bounded exponential backoff with jitter, honor `Retry-After`, and cap total attempts",
      "Retry immediately in a tight loop",
      "Retry every request forever at the same fixed interval",
      "Retry only after restarting the service",
    ],
    correctIndex: 0,
    explanation:
      "Exponential backoff reduces pressure as throttling persists, while jitter avoids synchronized retry waves. Honor provider `Retry-After` when valid, impose an attempt/deadline budget, and expose exhaustion rather than hiding the failure.",
  }),
  question({
    id: "python-idempotent-retry",
    skill: PYTHON,
    domain: "AI Backends, Data Pipelines & Scale",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A client times out after a payment-like operation may have succeeded. What makes retry safe?",
    options: [
      "A stable idempotency key and server-side deduplication of the operation result",
      "A new random request ID on every retry",
      "Retrying only from the browser",
      "Assuming a timeout means the server did no work",
    ],
    correctIndex: 0,
    explanation:
      "A timeout does not reveal whether the server committed the operation. A stable idempotency key lets the server recognize retries and return the original result, ideally with durable deduplication and clear expiration semantics. Non-idempotent side effects need explicit reconciliation.",
  }),
  question({
    id: "python-pandas-vectorization",
    skill: PYTHON,
    domain: "AI Backends, Data Pipelines & Scale",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A Pandas transformation uses `DataFrame.apply(axis=1)` over millions of rows. What should be evaluated first?",
    options: [
      "Vectorized column operations or array expressions that avoid Python-level row callbacks",
      "Converting every row to a dictionary before applying",
      "Adding more nested `apply` calls",
      "Increasing the DataFrame index size",
    ],
    correctIndex: 0,
    explanation:
      "Row-wise `apply` invokes Python code per row and often loses the benefit of optimized array kernels. Express filtering and arithmetic in vectorized operations where semantics allow, benchmark representative data, and account for temporary-array memory and null behavior.",
  }),
  question({
    id: "python-nplus1-orm",
    skill: PYTHON,
    domain: "AI Backends, Data Pipelines & Scale",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "An endpoint loads 100 projects, then issues one owner query per project. What is the best first fix?",
    options: [
      "Use eager loading or a batched query, then verify query count and response shape",
      "Increase the request timeout",
      "Open a new database connection for each owner",
      "Cache the first owner's result for every project",
    ],
    correctIndex: 0,
    explanation:
      "The N+1 pattern turns one page load into a query per row, adding round trips and database pressure. Eager-load or batch related data, preserve authorization filters, and test query counts with realistic cardinality rather than merely increasing timeouts.",
  }),
  question({
    id: "python-pipeline-checkpoint",
    skill: PYTHON,
    domain: "AI Backends, Data Pipelines & Scale",
    difficulty: "senior-bar",
    type: "architecture-tradeoff",
    prompt:
      "A nightly data pipeline must resume after partial failure without duplicating downstream writes. What should its design include?",
    options: [
      "Durable checkpoints plus idempotent output writes or transactional offsets",
      "A single in-memory counter that resets on restart",
      "A blind full replay with no deduplication",
      "A success log written before each stage starts",
    ],
    correctIndex: 0,
    explanation:
      "Durable progress lets a run resume, while idempotent writes or transactional offset commits prevent replay from duplicating effects. Define checkpoint boundaries, handle schema changes, and make partial-stage status observable so recovery is deterministic.",
  }),

  // Machine Learning — 15 applied questions.
  question({
    id: "ml-leakage-split",
    skill: ML,
    domain: "Evaluation & Data Leakage",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "A scaler is fit on the full dataset before train/test splitting. Why is the reported score optimistic?",
    options: [
      "Test-set distribution statistics influenced training preprocessing",
      "Scaling always changes the target labels",
      "A scaler prevents cross-validation",
      "The test set is now larger than training",
    ],
    correctIndex: 0,
    explanation:
      "Even without labels, preprocessing learned from test examples leaks information about the evaluation distribution. Split first and fit every learned transform only on training folds, ideally inside a pipeline that repeats this correctly during cross-validation.",
  }),
  question({
    id: "ml-temporal-split",
    skill: ML,
    domain: "Evaluation & Data Leakage",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A model predicts next-week demand from timestamped observations. Which validation design best reflects deployment?",
    options: [
      "A chronological holdout or rolling-origin evaluation that trains only on past data",
      "A random split that freely mixes future and past rows",
      "Evaluate on the training rows after shuffling",
      "Choose the split with the highest score",
    ],
    correctIndex: 0,
    explanation:
      "Random splitting can let future regimes inform training and overstate performance on a future-facing task. Use time-ordered evaluation, consider rolling windows and seasonality, and ensure feature windows never include information unavailable at prediction time.",
  }),
  question({
    id: "ml-class-imbalance",
    skill: ML,
    domain: "Evaluation & Data Leakage",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "Only 0.5% of events are fraud. Which evaluation signal is more informative than accuracy alone?",
    options: [
      "Precision/recall or PR-AUC at an operational threshold",
      "Accuracy rounded to two decimals",
      "Training loss only",
      "The count of model parameters",
    ],
    correctIndex: 0,
    explanation:
      "A model predicting the majority class can achieve high accuracy while finding no fraud. Precision-recall metrics expose the trade-off relevant to alert volume and missed cases; select thresholds using business costs and evaluate on a representative, untouched set.",
  }),
  question({
    id: "ml-calibration",
    skill: ML,
    domain: "Evaluation & Data Leakage",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A risk score of 0.8 is used to trigger manual review. What does calibration tell the team?",
    options: [
      "Whether predictions near 0.8 correspond to roughly 80% observed event frequency",
      "Whether the model has exactly 80% accuracy",
      "Whether every feature is causally valid",
      "Whether the inference server uses 80% CPU",
    ],
    correctIndex: 0,
    explanation:
      "Calibration compares predicted probabilities with empirical frequencies. It is distinct from ranking quality and accuracy, and matters when probabilities drive decisions or resource allocation. Validate calibration on representative data and monitor it as prevalence shifts.",
  }),
  question({
    id: "ml-cross-validation-group",
    skill: ML,
    domain: "Evaluation & Data Leakage",
    difficulty: "senior-bar",
    type: "bug-diagnosis",
    prompt:
      "The same patient's visits appear in both train and validation folds. What is the concern?",
    options: [
      "Patient-specific signals can leak across folds; split by patient or deployment unit",
      "The model cannot handle numeric features",
      "Cross-validation always duplicates labels",
      "The dataset must be sorted alphabetically",
    ],
    correctIndex: 0,
    explanation:
      "Repeated entities create correlated examples, letting the model recognize a patient rather than generalize. Grouped splitting keeps all observations for an entity together, and the grouping key should match the unit that must generalize in production.",
  }),
  question({
    id: "ml-feature-drift",
    skill: ML,
    domain: "Production Monitoring & Drift",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A deployed model's input feature distribution shifts, but labels arrive weeks later. What should monitoring do now?",
    options: [
      "Track input/data-quality drift and latency now, then evaluate performance when labels mature",
      "Retrain immediately on unlabeled production inputs as ground truth",
      "Treat a distribution shift as proof that accuracy fell",
      "Disable monitoring until all labels arrive",
    ],
    correctIndex: 0,
    explanation:
      "Unlabeled drift and schema checks provide leading indicators but do not establish outcome degradation. Monitor input distributions, missingness, serving health, and delayed label-based metrics separately; define investigation thresholds before automatic retraining.",
  }),
  question({
    id: "ml-training-serving-skew",
    skill: ML,
    domain: "Production Monitoring & Drift",
    difficulty: "senior-bar",
    type: "bug-diagnosis",
    prompt:
      "Offline validation is strong, while production predictions degrade after a feature pipeline change. What should be compared?",
    options: [
      "Training and serving feature definitions, transformations, and point-in-time availability",
      "Only the model filename",
      "The number of dashboards in the project",
      "Whether the production machine has more memory",
    ],
    correctIndex: 0,
    explanation:
      "Training-serving skew can come from different transformations, stale joins, or future information in training features. Reuse versioned feature logic where possible and test parity on fixed examples, including event-time versus processing-time behavior.",
  }),
  question({
    id: "ml-canary-model",
    skill: ML,
    domain: "Production Monitoring & Drift",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A new model version may affect customer decisions. Which rollout provides a controlled comparison?",
    options: [
      "Shadow or canary traffic with guardrail metrics and a rollback path",
      "Replace all traffic immediately without recording the model version",
      "Compare only training scores",
      "Randomly switch models per feature value",
    ],
    correctIndex: 0,
    explanation:
      "Shadowing or a small canary limits exposure while collecting latency, error, and outcome signals. Version predictions and datasets, predefine stop conditions, and keep a rollback path; ensure the experiment avoids unfair or unsafe assignment.",
  }),
  question({
    id: "ml-reproducible-artifact",
    skill: ML,
    domain: "Production Monitoring & Drift",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A model passes evaluation but cannot be reproduced six months later. What should the release bundle record?",
    options: [
      "Code and dependency versions, data/feature lineage, parameters, metrics, and artifact checksum",
      "Only the model display name",
      "A screenshot of the notebook output",
      "The developer's local environment variables",
    ],
    correctIndex: 0,
    explanation:
      "Reproducibility requires identifying the code, data snapshot or lineage, preprocessing, parameters, and resulting artifact. Checksums and immutable registry metadata help detect accidental replacement and support audits or rollback.",
  }),
  question({
    id: "ml-batch-inference",
    skill: ML,
    domain: "Serving & Resource Trade-offs",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A recommendation model can tolerate a 30-minute freshness window. Which serving approach may reduce cost?",
    options: [
      "Batch-score candidates on a schedule and serve the precomputed results",
      "Run a heavyweight model synchronously for every page view",
      "Recompute all historical scores on each request",
      "Disable caching and increase model size",
    ],
    correctIndex: 0,
    explanation:
      "A freshness budget can make batch inference cheaper and more predictable than per-request computation. Measure staleness and storage costs, define fallbacks for missing scores, and reserve online inference for features that truly require real-time inputs.",
  }),
  question({
    id: "ml-latency-tail",
    skill: ML,
    domain: "Serving & Resource Trade-offs",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "Model serving meets median latency but violates the p99 SLO. What is the best diagnostic approach?",
    options: [
      "Decompose tail latency across queueing, feature fetch, model compute, and serialization",
      "Optimize only average CPU utilization",
      "Increase the timeout until alerts stop",
      "Remove p99 from the dashboard",
    ],
    correctIndex: 0,
    explanation:
      "Tail latency often comes from queueing, slow dependencies, cold paths, or oversized batches rather than average model compute. Trace stages under realistic load, establish budgets, and apply bounded concurrency and timeouts before optimizing the true bottleneck.",
  }),
  question({
    id: "ml-batch-size",
    skill: ML,
    domain: "Serving & Resource Trade-offs",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "Increasing inference batch size improves throughput but worsens request latency. What is the right decision?",
    options: [
      "Choose a bounded batch/window that meets both throughput and latency SLOs under representative load",
      "Always maximize batch size",
      "Set batch size to one regardless of hardware",
      "Ignore queue time because model compute is fast",
    ],
    correctIndex: 0,
    explanation:
      "Batching amortizes overhead but can increase wait time and memory. Tune the batch limit and collection timeout against end-to-end percentiles, concurrency, and accelerator utilization; include overload behavior rather than optimizing throughput alone.",
  }),
  question({
    id: "ml-embedding-version",
    skill: ML,
    domain: "Retrieval & Generative AI Systems",
    difficulty: "senior-bar",
    type: "architecture-tradeoff",
    prompt:
      "A retrieval system changes embedding models. What migration concern is most important?",
    options: [
      "Embeddings from different model spaces are generally not directly comparable; version and re-index consistently",
      "New vectors can always be mixed with old vectors because dimensions match",
      "The vector database automatically translates all old embeddings",
      "Only document titles need re-embedding",
    ],
    correctIndex: 0,
    explanation:
      "Equal dimensions do not imply compatible semantic spaces. Version the encoder, index, and query path together; backfill or dual-index during migration and compare retrieval quality before switching traffic.",
  }),
  question({
    id: "ml-rag-grounding",
    skill: ML,
    domain: "Retrieval & Generative AI Systems",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt: "A RAG answer is fluent but cites irrelevant chunks. Which evaluation is most useful?",
    options: [
      "Measure retrieval relevance/coverage separately from answer faithfulness and task quality",
      "Score only language fluency",
      "Increase the prompt length without evaluating retrieval",
      "Treat every citation as proof of correctness",
    ],
    correctIndex: 0,
    explanation:
      "RAG quality has distinct retrieval and generation failure modes. Evaluate whether evidence is relevant and sufficient, then whether claims are supported by it; use representative queries, human review for high-impact cases, and explicit abstention behavior.",
  }),
  question({
    id: "ml-llm-rate-budget",
    skill: ML,
    domain: "Retrieval & Generative AI Systems",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A generative endpoint is billed by tokens and shares a provider quota. What is a robust control?",
    options: [
      "Enforce request/token budgets, concurrency limits, and bounded retries with usage telemetry",
      "Retry every failure without a deadline",
      "Allow unbounded prompt and output lengths",
      "Hide provider errors and report empty success",
    ],
    correctIndex: 0,
    explanation:
      "Token budgets and concurrency limits contain cost and quota pressure, while bounded retries prevent amplification. Record model/version, token use, latency, and failure categories, and return a clear degraded/error response when the budget is exhausted.",
  }),

  // SQL — 15 production questions.
  question({
    id: "sql-null-semantics",
    skill: SQL,
    domain: "Query Semantics & Correctness",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt: "Why does `WHERE deleted_at = NULL` return no deleted rows?",
    codeSnippet: "SELECT id FROM users WHERE deleted_at = NULL;",
    options: [
      "NULL comparisons evaluate to unknown; use `IS NULL`",
      "NULL is equal only when quoted",
      "The column must be indexed first",
      "SQL uses `== NULL` instead",
    ],
    correctIndex: 0,
    explanation:
      "SQL uses three-valued logic: comparing a value to NULL with equality yields unknown, not true. Use `IS NULL` or `IS NOT NULL`; also consider how nullability affects unique constraints and joins in the target database.",
  }),
  question({
    id: "sql-where-having",
    skill: SQL,
    domain: "Query Semantics & Correctness",
    difficulty: "intermediate",
    type: "code-trace",
    prompt: "Which clause filters groups after a `COUNT(*)` aggregate?",
    codeSnippet:
      "SELECT account_id, COUNT(*) AS n\nFROM events\nGROUP BY account_id\n___ COUNT(*) > 10",
    options: ["WHERE", "HAVING", "LIMIT", "ON"],
    correctIndex: 1,
    explanation:
      "`HAVING` filters grouped rows after aggregation; `WHERE` filters source rows before grouping. Push non-aggregate predicates into `WHERE` when possible to reduce work, then apply aggregate conditions in `HAVING`.",
  }),
  question({
    id: "sql-join-fanout",
    skill: SQL,
    domain: "Query Semantics & Correctness",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt: "A customer total doubles after joining order items. What should be checked?",
    options: [
      "Whether the join is one-to-many and the aggregate is computed after row fan-out",
      "Whether the database supports aliases",
      "Whether the SELECT ends in a semicolon",
      "Whether the customer table has a timestamp",
    ],
    correctIndex: 0,
    explanation:
      "Joining one customer to multiple items duplicates the customer-side values. Aggregate at the correct grain, pre-aggregate the many-side, or use a distinct strategy that matches semantics; do not mask fan-out with arbitrary `DISTINCT`.",
  }),
  question({
    id: "sql-parameter-binding",
    skill: SQL,
    domain: "Query Semantics & Correctness",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A search endpoint accepts a user-provided term. How should the value enter the SQL query?",
    options: [
      "As a bound parameter through the database driver",
      "By concatenating the raw string into SQL",
      "By removing quote characters manually",
      "By base64-encoding and concatenating it",
    ],
    correctIndex: 0,
    explanation:
      "Bound parameters separate values from SQL syntax and let the driver handle encoding. Dynamic identifiers such as column names need a strict allowlist because parameters typically bind values, not SQL structure.",
  }),
  question({
    id: "sql-pagination-stability",
    skill: SQL,
    domain: "Query Semantics & Correctness",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A feed uses `LIMIT/OFFSET` while rows are inserted continuously. Why can pages skip or repeat items?",
    options: [
      "The ordered result shifts between requests; use a stable unique ordering and cursor/keyset pagination",
      "LIMIT always returns random rows",
      "OFFSET locks the table",
      "Pagination is unsupported with indexes",
    ],
    correctIndex: 0,
    explanation:
      "Offset positions can move as new rows arrive, causing duplicates or omissions across requests. Order by a stable unique key and use a cursor predicate; decide how snapshot consistency should work when the dataset changes during traversal.",
  }),
  question({
    id: "sql-index-selectivity",
    skill: SQL,
    domain: "Indexing & Query Plans",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A query filters a large table by tenant and recent timestamp. Which index decision is best grounded?",
    options: [
      "Inspect the query plan and consider a composite index matching selective predicates and ordering",
      "Add an index to every column",
      "Index only columns that appear in SELECT",
      "Assume the database will combine every index optimally",
    ],
    correctIndex: 0,
    explanation:
      "Index order, selectivity, sort needs, and write overhead all matter. Use the actual execution plan and representative cardinalities to choose a composite index, then benchmark both reads and write/storage costs.",
  }),
  question({
    id: "sql-covering-index",
    skill: SQL,
    domain: "Indexing & Query Plans",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A hot lookup reads a few columns from a selective predicate. What can a covering index improve?",
    options: [
      "It may satisfy the query from the index without fetching table rows, at added storage/write cost",
      "It eliminates the need for transaction isolation",
      "It guarantees the query is O(1)",
      "It automatically compresses all table data",
    ],
    correctIndex: 0,
    explanation:
      "Including projected columns can allow an index-only/covering access path, reducing heap lookups. The optimizer and visibility rules determine whether it is used; wider indexes consume storage and increase write amplification.",
  }),
  question({
    id: "sql-sargable-filter",
    skill: SQL,
    domain: "Indexing & Query Plans",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A timestamp index is ignored by a daily report predicate. What rewrite is often more index-friendly?",
    codeSnippet: "WHERE DATE(created_at) = DATE '2026-12-01'",
    options: [
      "Use a half-open range on the raw column: `created_at >= start AND created_at < next_day`",
      "Wrap the column in more formatting functions",
      "Cast every row to text",
      "Remove the date predicate",
    ],
    correctIndex: 0,
    explanation:
      "Applying a function to every indexed column value can make a normal B-tree index less usable. A half-open timestamp range preserves precision and handles day boundaries; verify timezone semantics and inspect the actual plan.",
  }),
  question({
    id: "sql-explain-analyze",
    skill: SQL,
    domain: "Indexing & Query Plans",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "A query is slow only at production cardinality. What is the most useful next step?",
    options: [
      "Inspect an execution plan with realistic data and compare estimated versus actual rows",
      "Rename the query",
      "Add arbitrary indexes without checking the plan",
      "Measure only on an empty local database",
    ],
    correctIndex: 0,
    explanation:
      "Plans reveal scans, join strategies, sort spills, and cardinality estimation errors. Use representative data and safe tooling; `EXPLAIN ANALYZE` executes the statement, so avoid running mutating queries casually in production.",
  }),
  question({
    id: "sql-transaction-isolation",
    skill: SQL,
    domain: "Transactions & Reliability",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "Two workers decrement stock after reading the same quantity. What protects the invariant?",
    options: [
      "A conditional atomic update or suitable locking/isolation with retry on serialization conflict",
      "A client-side check before the transaction",
      "A longer sleep between read and write",
      "A unique index on an unrelated name column",
    ],
    correctIndex: 0,
    explanation:
      "A read-then-write race can oversell inventory. Encode the invariant in an atomic conditional update or use appropriate locking/isolation, inspect affected-row count, and handle deadlocks or serialization retries with bounded idempotent logic.",
  }),
  question({
    id: "sql-deadlock-order",
    skill: SQL,
    domain: "Transactions & Reliability",
    difficulty: "senior-bar",
    type: "bug-diagnosis",
    prompt:
      "Two transactions deadlock while updating the same set of accounts in opposite orders. What reduces this risk?",
    options: [
      "Acquire row locks in a consistent deterministic order and retry deadlock victims safely",
      "Disable all constraints",
      "Increase each transaction's duration",
      "Catch every database error and report success",
    ],
    correctIndex: 0,
    explanation:
      "Consistent lock ordering reduces circular wait, though deadlocks can still occur under contention. Keep transactions short, index predicates, and retry only recognized transient deadlock failures with bounded backoff and idempotent effects.",
  }),
  question({
    id: "sql-migration-expand-contract",
    skill: SQL,
    domain: "Transactions & Reliability",
    difficulty: "senior-bar",
    type: "architecture-tradeoff",
    prompt:
      "A zero-downtime release renames a heavily used column. Which migration sequence is safest?",
    options: [
      "Add the new column, dual-write/backfill, switch readers, then remove the old column in a later release",
      "Rename it in place while old application instances still run",
      "Drop the old column before deploying code",
      "Backfill by holding an exclusive lock for the entire table",
    ],
    correctIndex: 0,
    explanation:
      "Expand-contract keeps old and new application versions compatible during rolling deploys. Backfill in bounded batches, verify parity, switch reads, and remove the old field only after all clients have migrated.",
  }),
  question({
    id: "sql-idempotent-upsert",
    skill: SQL,
    domain: "Transactions & Reliability",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "An ingestion job may replay the same event after a timeout. What makes persistence safe?",
    options: [
      "A stable event key with a unique constraint and an intentional conflict action",
      "A new random primary key for every replay",
      "A client-side set that is lost on restart",
      "Ignoring database conflict errors and assuming success",
    ],
    correctIndex: 0,
    explanation:
      "A durable uniqueness constraint enforces deduplication across workers and restarts. Choose whether conflicts should update, ignore, or compare payload versions, and make the operation's return semantics clear to callers.",
  }),
  question({
    id: "sql-n-plus-one",
    skill: SQL,
    domain: "Performance & Data Access",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt: "A page performs one query for each related row. What is the standard remedy?",
    options: [
      "Batch the relation lookup or use an appropriate join/eager-load strategy",
      "Increase the web worker count only",
      "Run each query on a new connection",
      "Cache unrelated records",
    ],
    correctIndex: 0,
    explanation:
      "N+1 queries add round trips that grow with result count. Batch or join related data while preserving pagination and authorization; assert query counts in tests and avoid returning an oversized joined result.",
  }),
  question({
    id: "sql-cte-materialization",
    skill: SQL,
    domain: "Performance & Data Access",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A complex query uses a CTE several times and has regressed after a database upgrade. What should the engineer do?",
    options: [
      "Inspect the plan and the engine's CTE inlining/materialization behavior before rewriting",
      "Assume every CTE is always an optimization fence",
      "Replace all CTEs with temporary tables",
      "Remove filters to simplify the plan",
    ],
    correctIndex: 0,
    explanation:
      "CTE optimization semantics vary by database and version; some are inlined while others may materialize. Compare plans and runtime on realistic data, then choose a form that avoids redundant work without changing correctness.",
  }),

  // TypeScript and React — 15 production questions.
  question({
    id: "ts-discriminated-union",
    skill: TS_REACT,
    domain: "Type Safety & State Modeling",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A component receives success, loading, and error states with different fields. Which type design prevents invalid combinations?",
    options: [
      "A discriminated union keyed by a literal `status` field",
      "One interface with every field optional",
      "A stringly typed object with unchecked casts",
      "Three unrelated booleans that may all be true",
    ],
    correctIndex: 0,
    explanation:
      "A discriminant lets TypeScript narrow the fields valid for each state and makes impossible combinations harder to construct. Model transitions explicitly and validate unknown network data at runtime because static types do not validate JSON.",
  }),
  question({
    id: "ts-unknown-boundary",
    skill: TS_REACT,
    domain: "Type Safety & State Modeling",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "A JSON response is typed as `any` and a runtime crash reaches production. What is the safer boundary?",
    options: [
      "Treat parsed data as `unknown` and validate its shape before use",
      "Cast it to the expected interface",
      "Disable strict null checks",
      "Use `any` only in the component rendering path",
    ],
    correctIndex: 0,
    explanation:
      "`unknown` forces narrowing before property access, while an assertion only changes the compiler's belief. Validate external data with explicit guards or a schema and handle invalid payloads as errors.",
  }),
  question({
    id: "ts-exhaustive-switch",
    skill: TS_REACT,
    domain: "Type Safety & State Modeling",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A newly added action type silently falls through an old reducer. What improves compile-time detection?",
    codeSnippet:
      "switch (action.type) {\n  case 'save': return save(state, action);\n  default: return state;\n}",
    options: [
      "Use an exhaustive `never` check for the union after handling known cases",
      "Return the input state for every unknown action",
      "Cast `action` to `any` in the default branch",
      "Add a timeout before the switch",
    ],
    correctIndex: 0,
    explanation:
      "An exhaustive `never` assertion makes the compiler report an unhandled union member when the action type grows. It is especially useful in reducers and protocol handlers, where a silent default can hide a missing state transition.",
  }),
  question({
    id: "ts-narrow-async-catch",
    skill: TS_REACT,
    domain: "Type Safety & State Modeling",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt: "With strict TypeScript, what is the robust way to display a caught error message?",
    options: [
      "Narrow the caught `unknown` value with `instanceof Error` and provide a safe fallback",
      "Assume every rejection is an `Error`",
      "Cast the value to `string`",
      "Suppress the catch parameter type",
    ],
    correctIndex: 0,
    explanation:
      "JavaScript permits throwing arbitrary values, so catch values should be treated as unknown. Narrow known errors and use a generic message for other values; do not expose stack traces or credentials in user-facing output.",
  }),
  question({
    id: "react-stale-closure",
    skill: TS_REACT,
    domain: "React Concurrency & Rendering",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "A delayed callback increments a counter but repeatedly writes the same value. What is the likely issue?",
    codeSnippet: "setTimeout(() => setCount(count + 1), 1000)",
    options: [
      "The callback captured a stale render value; use a functional state update when based on prior state",
      "React state updates are always synchronous",
      "The timer changes the DOM outside React",
      "Numbers cannot be stored in state",
    ],
    correctIndex: 0,
    explanation:
      "The callback closes over the `count` from the render that created it. `setCount(current => current + 1)` derives from the latest queued state, which is robust for delayed or batched updates.",
  }),
  question({
    id: "react-effect-dependencies",
    skill: TS_REACT,
    domain: "React Concurrency & Rendering",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "An effect uses a changing `userId` but does not rerun when it changes. What should be corrected?",
    codeSnippet: "useEffect(() => { loadUser(userId); }, [])",
    options: [
      "Include `userId` in the dependency list and handle stale responses or cancellation",
      "Remove the effect and mutate the DOM directly",
      "Disable the exhaustive-deps rule everywhere",
      "Make `userId` a global variable",
    ],
    correctIndex: 0,
    explanation:
      "Dependencies describe the reactive values an effect uses. Include `userId`, then prevent an older request from overwriting newer state through aborting or an active-request guard; effect cleanup should release subscriptions and timers.",
  }),
  question({
    id: "react-effect-fetch-race",
    skill: TS_REACT,
    domain: "React Concurrency & Rendering",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A user switches profiles quickly and sees the first profile's response last. What prevents this race?",
    options: [
      "Abort or invalidate the previous request in effect cleanup",
      "Add an arbitrary delay before rendering",
      "Store the response in a module global",
      "Ignore the selected profile after mount",
    ],
    correctIndex: 0,
    explanation:
      "Network completion order is not guaranteed to match request order. Abort the previous request where supported or guard state updates with a request identity, and ensure cleanup runs when dependencies change or the component unmounts.",
  }),
  question({
    id: "react-key-identity",
    skill: TS_REACT,
    domain: "React Concurrency & Rendering",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "A sortable list uses array indexes as React keys and local input state moves to another row. Why?",
    options: [
      "Index keys identify positions, not stable items, so reconciliation can reuse the wrong component state",
      "React keys are visible to users",
      "Inputs cannot be rendered in arrays",
      "Sorting automatically clears component state",
    ],
    correctIndex: 0,
    explanation:
      "Keys tell React which item instance persists across insertions and reordering. Use a stable item identifier; an index is safe only when the list is static and never reordered or spliced.",
  }),
  question({
    id: "react-transition-urgent",
    skill: TS_REACT,
    domain: "React Concurrency & Rendering",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A large filtered list blocks typing while results render. Which React mechanism can defer non-urgent work?",
    options: [
      "Use a transition or deferred value for the expensive result update while keeping input state urgent",
      "Debounce the input with a multi-second delay in all cases",
      "Move every state update into `useEffect`",
      "Disable rendering until typing stops permanently",
    ],
    correctIndex: 0,
    explanation:
      "Transitions mark expensive rendering as non-urgent so direct input feedback remains responsive. They do not make computation cheaper; profile the render, virtualize large lists, and preserve accessible loading or stale-result cues.",
  }),
  question({
    id: "react-query-cache-key",
    skill: TS_REACT,
    domain: "Data Fetching & API Boundaries",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "A cached search result for one tenant appears in another tenant's view. What should be fixed?",
    options: [
      "Include all data-scope inputs such as tenant and query in the cache key, and enforce server authorization",
      "Set the cache lifetime to infinity",
      "Hide the result with CSS",
      "Use the same cache key for every query",
    ],
    correctIndex: 0,
    explanation:
      "A cache key must represent every input that changes the result, including user or tenant scope. Cache partitioning is not authorization: the server must still enforce access, and sensitive cache state should be cleared on identity changes.",
  }),
  question({
    id: "react-optimistic-rollback",
    skill: TS_REACT,
    domain: "Data Fetching & API Boundaries",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt: "An optimistic update is rejected by the server. What should the UI do?",
    options: [
      "Rollback or reconcile from authoritative state, show the error, and avoid claiming success",
      "Keep the optimistic state forever",
      "Retry the same mutation without limit",
      "Delete the entire query cache",
    ],
    correctIndex: 0,
    explanation:
      "Optimistic state is provisional. On failure, restore a snapshot or refetch authoritative data, communicate the failure, and make retries deliberate; concurrent mutations need versioning or reconciliation to avoid rolling back newer changes.",
  }),
  question({
    id: "react-error-boundary-scope",
    skill: TS_REACT,
    domain: "Data Fetching & API Boundaries",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A route should recover from a rendering failure without taking down the application shell. What boundary helps?",
    options: [
      "A scoped error boundary with a useful fallback and reset/retry path",
      "A global `try/catch` around the JSX expression",
      "A `console.log` in every render",
      "Suppressing all component errors",
    ],
    correctIndex: 0,
    explanation:
      "Error boundaries isolate render/lifecycle failures within a chosen subtree and provide a recovery UI. They do not catch every asynchronous error, so data operations still need explicit error states and diagnostics.",
  }),
  question({
    id: "react-controlled-input",
    skill: TS_REACT,
    domain: "Data Fetching & API Boundaries",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "A controlled input becomes read-only after its first keystroke. What is the usual cause?",
    codeSnippet: "<input value={name} onChange={() => {}} />",
    options: [
      "The change handler does not update the state that supplies `value`",
      "Inputs cannot use string state",
      "React requires a form submit for every character",
      "The `value` prop must be removed from all inputs",
    ],
    correctIndex: 0,
    explanation:
      "A controlled input reflects the supplied state. If the handler does not update it, React renders the old value again. Update state from the event and choose controlled or uncontrolled ownership consistently.",
  }),
  question({
    id: "react-server-client-boundary",
    skill: TS_REACT,
    domain: "Data Fetching & API Boundaries",
    difficulty: "senior-bar",
    type: "architecture-tradeoff",
    prompt:
      "A server-rendered route needs a private API credential. Where should that credential be used?",
    options: [
      "In a server-only function with authorization checks, returning only the data the client needs",
      "In a client component environment variable prefixed for browser exposure",
      "In a hidden HTML input",
      "In the URL query string",
    ],
    correctIndex: 0,
    explanation:
      "Private credentials must remain in a server-only boundary and never be serialized into HTML or client bundles. Authenticate and authorize each operation, minimize returned data, and avoid logging secrets.",
  }),
  question({
    id: "react-accessible-dialog",
    skill: TS_REACT,
    domain: "Accessibility & Performance",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A custom modal traps the pointer but not keyboard focus. What is required for a usable dialog?",
    options: [
      "Move focus inside, keep tab navigation contained, support Escape when appropriate, and restore focus on close",
      "Add a larger shadow",
      "Disable all keyboard input while open",
      "Use `aria-hidden` on the dialog itself",
    ],
    correctIndex: 0,
    explanation:
      "A modal dialog needs a managed focus lifecycle and an accessible name/description. Prefer a vetted dialog primitive, ensure background content is not operable, and verify keyboard behavior with assistive technology.",
  }),
  question({
    id: "react-memoization-profile",
    skill: TS_REACT,
    domain: "Accessibility & Performance",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt: "A team proposes wrapping every component in `memo`. What is the best response?",
    options: [
      "Profile first; memoization helps only when render cost and prop stability justify its overhead",
      "Memoization always reduces total work",
      "React requires memo for correctness",
      "Memoization prevents state updates",
    ],
    correctIndex: 0,
    explanation:
      "Memoization has comparison and maintenance costs and cannot help when props change every render. Profile representative interactions, optimize the actual hot path, and preserve correctness rather than relying on referential tricks.",
  }),

  // System design and APIs — 15 production questions.
  question({
    id: "system-idempotency-key",
    skill: SYSTEM_DESIGN,
    domain: "API Contracts & Reliability",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A client retries a create-order request after a timeout. Which contract prevents duplicate orders?",
    options: [
      "A client-supplied idempotency key stored with the operation result",
      "A new random key for every retry",
      "A longer client timeout only",
      "A success response before the write begins",
    ],
    correctIndex: 0,
    explanation:
      "The server can associate repeated requests with one durable operation and return the original result. Define key scope, expiration, payload conflict behavior, and atomic persistence so retries remain safe across processes.",
  }),
  question({
    id: "system-timeout-budget",
    skill: SYSTEM_DESIGN,
    domain: "API Contracts & Reliability",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt: "A request makes three sequential downstream calls. How should deadlines be set?",
    options: [
      "Propagate an end-to-end deadline and allocate bounded per-call budgets within it",
      "Give each call an unlimited timeout",
      "Set every downstream timeout longer than the client deadline",
      "Retry until one call succeeds",
    ],
    correctIndex: 0,
    explanation:
      "Independent long timeouts can outlive the caller and consume capacity after the result is useless. Propagate a deadline, reserve time for response handling, and ensure retries fit the remaining budget.",
  }),
  question({
    id: "system-circuit-breaker",
    skill: SYSTEM_DESIGN,
    domain: "API Contracts & Reliability",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A downstream dependency is failing and requests are piling up. What can a circuit breaker provide?",
    options: [
      "Fail fast after a threshold, allow controlled probes, and avoid amplifying dependency overload",
      "Guarantee the dependency becomes healthy",
      "Replace authentication checks",
      "Retry every request immediately",
    ],
    correctIndex: 0,
    explanation:
      "A circuit breaker limits repeated calls during failure and permits a controlled half-open recovery probe. Pair it with timeouts, bulkheads, and meaningful fallback semantics; it is not a substitute for dependency health or correctness.",
  }),
  question({
    id: "system-api-versioning",
    skill: SYSTEM_DESIGN,
    domain: "API Contracts & Reliability",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A response field must change while mobile clients update slowly. What is the safest evolution strategy?",
    options: [
      "Prefer an additive compatible change, measure adoption, then deprecate through an explicit lifecycle",
      "Rename and remove the field immediately",
      "Return different schemas randomly",
      "Require every client to update on the same day",
    ],
    correctIndex: 0,
    explanation:
      "Clients often deploy on different schedules. Add compatible fields or endpoints, monitor usage, communicate deprecation, and remove old behavior only after a defined support window and migration evidence.",
  }),
  question({
    id: "system-pagination-cursor",
    skill: SYSTEM_DESIGN,
    domain: "API Contracts & Reliability",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A high-volume API list endpoint needs stable pagination as new records arrive. What is a strong approach?",
    options: [
      "Use keyset pagination with a stable unique sort key and an opaque cursor",
      "Use increasing offsets with no ordering",
      "Return the entire table",
      "Randomly sample a page on each request",
    ],
    correctIndex: 0,
    explanation:
      "Keyset pagination seeks from the last observed key and avoids large offset scans and position shifts. The cursor should encode a stable ordering tuple, be validated, and not grant access beyond normal authorization.",
  }),
  question({
    id: "system-queue-outbox",
    skill: SYSTEM_DESIGN,
    domain: "Async Processing & Messaging",
    difficulty: "senior-bar",
    type: "architecture-tradeoff",
    prompt:
      "A database update and event publish must not diverge if the process crashes. What pattern helps?",
    options: [
      "Write an outbox event in the same database transaction and publish it asynchronously",
      "Publish first and hope the database commit succeeds",
      "Use an in-memory queue with no persistence",
      "Ignore publish failures after returning success",
    ],
    correctIndex: 0,
    explanation:
      "The transactional outbox atomically records state change and publication intent. A relay can deliver at least once, so consumers should be idempotent; monitor lag and define retention/replay behavior.",
  }),
  question({
    id: "system-at-least-once",
    skill: SYSTEM_DESIGN,
    domain: "Async Processing & Messaging",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A message broker redelivers after a worker crashes mid-handler. What should the consumer assume?",
    options: [
      "Delivery may happen more than once, so processing should be idempotent or deduplicated",
      "Each message is guaranteed to be handled exactly once across all failures",
      "The broker will infer and undo external side effects",
      "Acknowledgment should happen before any validation",
    ],
    correctIndex: 0,
    explanation:
      "At-least-once delivery trades duplicates for durability. Make side effects idempotent, persist deduplication keys where necessary, and acknowledge only after durable processing; exactly-once claims are usually scoped to a system boundary.",
  }),
  question({
    id: "system-backpressure-queue",
    skill: SYSTEM_DESIGN,
    domain: "Async Processing & Messaging",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt: "Producers consistently outpace consumers. What is the most important design response?",
    options: [
      "Bound queues and define admission control, load shedding, or scalable consumer capacity",
      "Allow unbounded queue growth",
      "Increase message retention without limit",
      "Drop monitoring to reduce overhead",
    ],
    correctIndex: 0,
    explanation:
      "An unbounded queue converts overload into memory use and unbounded latency. Set capacity, observe age and depth, and choose a policy such as backpressure, rejection, prioritization, or controlled scaling.",
  }),
  question({
    id: "system-event-ordering",
    skill: SYSTEM_DESIGN,
    domain: "Async Processing & Messaging",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "Events for one account must be applied in order, while other accounts should run concurrently. What partitioning helps?",
    options: [
      "Partition by account key and preserve order within each partition",
      "Use one global single-threaded consumer forever",
      "Randomly partition each event",
      "Sort events by payload size",
    ],
    correctIndex: 0,
    explanation:
      "A stable partition key preserves per-entity ordering while allowing parallelism across keys. Hot keys can still bottleneck; define sequence/version checks and consider whether strict order is truly required.",
  }),
  question({
    id: "system-sharding-key",
    skill: SYSTEM_DESIGN,
    domain: "Data & Scaling Boundaries",
    difficulty: "senior-bar",
    type: "architecture-tradeoff",
    prompt: "A multi-tenant store may need sharding later. What property makes a good shard key?",
    options: [
      "It distributes load while keeping common access patterns and tenant isolation practical",
      "It is the longest field in each row",
      "It changes for every query",
      "It guarantees every shard receives identical traffic",
    ],
    correctIndex: 0,
    explanation:
      "Shard keys affect distribution, locality, hot spots, and cross-shard operations. Model real access patterns and tenant sizes, plan rebalancing, and avoid assuming a hash alone solves skew or compliance boundaries.",
  }),
  question({
    id: "system-cache-invalidation",
    skill: SYSTEM_DESIGN,
    domain: "Data & Scaling Boundaries",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "Cached profile data must become visible shortly after an update. Which strategy should be explicit?",
    options: [
      "Define TTL/invalidation semantics and consistency expectations, with versioning or write-through where needed",
      "Cache forever because writes are rare",
      "Clear an unrelated cache key",
      "Assume every cache is strongly consistent",
    ],
    correctIndex: 0,
    explanation:
      "Cache correctness depends on freshness requirements and write paths. Use a deliberate TTL/invalidation strategy, account for races between writes and stale fills, and expose cache metrics so stale reads are diagnosable.",
  }),
  question({
    id: "system-read-replica-lag",
    skill: SYSTEM_DESIGN,
    domain: "Data & Scaling Boundaries",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A user writes a record and immediately reads from a lagging replica. What behavior should the API consider?",
    options: [
      "Read-your-writes routing or a consistency token for the critical follow-up read",
      "Assume replicas never lag",
      "Retry against every replica simultaneously",
      "Return a fabricated success payload",
    ],
    correctIndex: 0,
    explanation:
      "Asynchronous replicas can return stale state immediately after a write. Route critical reads to the primary or carry a commit/version token until replicas catch up; make the consistency trade-off explicit rather than hiding missing data.",
  }),
  question({
    id: "system-slo-error-budget",
    skill: SYSTEM_DESIGN,
    domain: "Observability & Resilience",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A service has a 99.9% monthly availability objective. What does its error budget represent?",
    options: [
      "The tolerated unreliability that guides release risk and reliability investment",
      "A guaranteed number of successful requests",
      "The maximum CPU usage",
      "A replacement for incident response",
    ],
    correctIndex: 0,
    explanation:
      "An error budget translates an SLO into an allowable failure rate over a window. Teams can use burn rate and budget consumption to prioritize reliability work and gate risky changes, while still tracking latency and correctness objectives.",
  }),
  question({
    id: "system-trace-correlation",
    skill: SYSTEM_DESIGN,
    domain: "Observability & Resilience",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A request crosses several services and fails intermittently. Which telemetry most helps trace the path?",
    options: [
      "Correlated distributed traces with request IDs and bounded-cardinality metrics",
      "One unstructured log line at process startup",
      "A metric label containing every user ID",
      "Screenshots of each service dashboard",
    ],
    correctIndex: 0,
    explanation:
      "Trace context links spans across service boundaries and helps locate latency/failure stages. Pair traces with metrics and structured logs, while avoiding high-cardinality or sensitive identifiers in metric labels.",
  }),
  question({
    id: "system-bulkhead",
    skill: SYSTEM_DESIGN,
    domain: "Observability & Resilience",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A slow recommendation dependency consumes all web request workers. What resilience pattern limits collateral impact?",
    options: [
      "A bulkhead with bounded concurrency and a clear fallback or rejection policy",
      "An unbounded thread pool",
      "A retry loop in every worker",
      "Disabling request timeouts",
    ],
    correctIndex: 0,
    explanation:
      "Bulkheads isolate resource pools so one dependency cannot exhaust the whole service. Bound concurrency and queueing, set deadlines, and define a truthful fallback; measure whether the fallback itself remains safe.",
  }),

  // Data Structures — 15 applied questions.
  question({
    id: "ds-hash-map-complexity",
    skill: DATA_STRUCTURES,
    domain: "Complexity & Lookup",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A membership test runs for every item in a large input list. Which structure usually improves average lookup?",
    options: [
      "A hash set, with average O(1) membership and additional memory",
      "A linked list, with guaranteed O(1) lookup",
      "A stack, because it sorts values",
      "A queue, because it deduplicates automatically",
    ],
    correctIndex: 0,
    explanation:
      "Hash sets provide average constant-time membership under reasonable hashing, versus linear scans in a list. They use extra memory, require hashable keys, and have worst-case caveats; choose based on workload and ordering requirements.",
  }),
  question({
    id: "ds-two-sum-map",
    skill: DATA_STRUCTURES,
    domain: "Complexity & Lookup",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "For a one-pass two-sum lookup, what is the usual time-space trade-off?",
    options: [
      "Store previously seen values in a hash map for O(n) expected time and O(n) space",
      "Sort repeatedly inside a nested loop for O(1) space",
      "Use a queue and scan all prior values each time",
      "Use recursion to guarantee O(log n) total time",
    ],
    correctIndex: 0,
    explanation:
      "A map of seen values lets each complement check take expected O(1), giving O(n) expected time at O(n) space. Handle duplicate values and return the required indices consistently.",
  }),
  question({
    id: "ds-binary-search-invariant",
    skill: DATA_STRUCTURES,
    domain: "Complexity & Lookup",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A binary search loops forever on a two-element range. Which property is likely broken?",
    options: [
      "The interval bounds do not shrink on every iteration",
      "The input is stored in an array",
      "The midpoint is an integer",
      "The comparison uses a key",
    ],
    correctIndex: 0,
    explanation:
      "Binary search needs a precise inclusive/exclusive interval invariant and a midpoint update that strictly reduces it. Test empty, singleton, duplicate, and boundary targets; overflow-safe midpoint calculation matters in fixed-width integer languages.",
  }),
  question({
    id: "ds-hash-collision",
    skill: DATA_STRUCTURES,
    domain: "Complexity & Lookup",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A hash table degrades under many collisions. What is the general performance consequence?",
    options: [
      "Operations can approach linear time as collision resolution examines many entries",
      "Collisions make lookup constant-time",
      "The table silently sorts all values",
      "The table changes into a queue",
    ],
    correctIndex: 0,
    explanation:
      "Hash tables rely on distributing keys across buckets; severe collisions increase probing or chain traversal. Implementations mitigate this with resizing and collision strategies, but expected complexity is not an unconditional worst-case guarantee.",
  }),
  question({
    id: "ds-sort-stability",
    skill: DATA_STRUCTURES,
    domain: "Ordering & Selection",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "Records are sorted by department, then displayed in an existing priority order within each department. What property helps?",
    options: [
      "A stable sort preserves the relative order of equal department keys",
      "An unstable sort always preserves ties",
      "A heap preserves all original order",
      "Hash iteration order is a substitute for sorting",
    ],
    correctIndex: 0,
    explanation:
      "A stable sort maintains input order among equal keys, enabling multi-pass sorting when each pass is stable. If the prior order is not explicitly established, include the secondary key in the comparator.",
  }),
  question({
    id: "ds-heap-topk",
    skill: DATA_STRUCTURES,
    domain: "Ordering & Selection",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "Find the largest k items from a stream where k is much smaller than n. Which approach is often efficient?",
    options: [
      "Maintain a size-k min-heap for O(n log k) time and O(k) extra space",
      "Sort the full stream after every item",
      "Keep every item in a linked list and scan it repeatedly",
      "Use a stack to maintain sorted order with no comparisons",
    ],
    correctIndex: 0,
    explanation:
      "A size-k heap keeps the current top candidates and updates in O(log k) per item, yielding O(n log k) time and O(k) memory. For k near n, a full sort may be simpler or faster; benchmark the actual ratio.",
  }),
  question({
    id: "ds-merge-sort-inversions",
    skill: DATA_STRUCTURES,
    domain: "Ordering & Selection",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A reporting job needs both sorted output and an inversion count. Which algorithmic idea supports O(n log n)?",
    options: [
      "Count cross-half inversions during merge sort",
      "Compare every pair in a nested loop",
      "Use breadth-first search on the array",
      "Insert each value at index zero in a list",
    ],
    correctIndex: 0,
    explanation:
      "During merge, when a right-half value precedes remaining left-half values, those remaining items form cross inversions. Counting them while merging preserves O(n log n) time, unlike checking all pairs in O(n²).",
  }),
  question({
    id: "ds-deduplicate-order",
    skill: DATA_STRUCTURES,
    domain: "Ordering & Selection",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "Remove duplicates while preserving first-seen order. What is a suitable approach?",
    options: [
      "Track seen keys in a set while appending first occurrences to an output list",
      "Convert to a set and assume its order is the contract",
      "Sort first, which preserves original order among all values",
      "Compare each item only with the previous item",
    ],
    correctIndex: 0,
    explanation:
      "A seen set gives expected constant-time membership while the output list preserves encounter order. Confirm that values are hashable and define normalization/equality semantics before deduplicating production data.",
  }),
  question({
    id: "ds-bfs-shortest-path",
    skill: DATA_STRUCTURES,
    domain: "Graphs & Traversal",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "Find the shortest path by edge count in an unweighted graph. Which traversal fits?",
    options: [
      "Breadth-first search with a queue and visited set",
      "Depth-first search without tracking visited nodes",
      "Dijkstra with arbitrary negative weights",
      "A stack that explores one branch completely",
    ],
    correctIndex: 0,
    explanation:
      "BFS explores vertices by increasing distance in an unweighted graph, so first discovery gives a shortest edge-count path. A visited set prevents cycles and repeated work; complexity is O(V+E) with adjacency lists.",
  }),
  question({
    id: "ds-dfs-cycle",
    skill: DATA_STRUCTURES,
    domain: "Graphs & Traversal",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A graph traversal revisits nodes and can overflow the stack on cyclic input. What is missing?",
    options: [
      "A visited/in-progress state appropriate to the graph traversal",
      "A larger output array",
      "A sorted adjacency list",
      "A random starting node",
    ],
    correctIndex: 0,
    explanation:
      "Cycles require tracking visited nodes; directed cycle detection may distinguish active recursion from fully processed nodes. Iterative traversal can avoid call-stack limits on deep graphs.",
  }),
  question({
    id: "ds-union-find",
    skill: DATA_STRUCTURES,
    domain: "Graphs & Traversal",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A system processes many connectivity merges and queries on an initially disconnected set. What structure is effective?",
    options: [
      "Disjoint-set union with path compression and union by rank/size",
      "A sorted array that is fully rebuilt after each merge",
      "A stack for every possible pair",
      "A binary search tree with no parent links",
    ],
    correctIndex: 0,
    explanation:
      "Union-find supports near-constant amortized operations with path compression and union by rank/size. It answers connectivity under merges but does not efficiently support arbitrary edge deletions without more advanced structures.",
  }),
  question({
    id: "ds-topological-cycle",
    skill: DATA_STRUCTURES,
    domain: "Graphs & Traversal",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A dependency scheduler emits fewer nodes than expected from Kahn's algorithm. What does that indicate?",
    options: [
      "Some remaining nodes participate in or depend on a directed cycle",
      "The queue is sorted incorrectly",
      "The graph has no edges",
      "Every node was processed twice",
    ],
    correctIndex: 0,
    explanation:
      "If Kahn's algorithm processes fewer than V nodes, the remaining subgraph has no zero-indegree node and therefore contains a cycle or nodes blocked by one. Report the cycle context rather than silently dropping tasks.",
  }),
  question({
    id: "ds-linked-list-delete",
    skill: DATA_STRUCTURES,
    domain: "Memory & Data Structure Trade-offs",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "When can a linked list outperform a dynamic array for frequent insertion?",
    options: [
      "When the insertion position/node is already known and pointer traversal cost is not required",
      "For random indexed reads",
      "For cache-friendly sequential scans",
      "Whenever the collection is small",
    ],
    correctIndex: 0,
    explanation:
      "A linked list can insert or remove in O(1) once the node is located, but finding a position is O(n) and pointer chasing hurts locality. Dynamic arrays often outperform lists in practice for scans and indexed access.",
  }),
  question({
    id: "ds-lru-cache",
    skill: DATA_STRUCTURES,
    domain: "Memory & Data Structure Trade-offs",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt: "What combination supports O(1) average lookup and recency updates in an LRU cache?",
    options: [
      "A hash map plus a doubly linked list",
      "A queue plus a binary search tree",
      "A stack plus a sorted array",
      "A trie plus a FIFO queue",
    ],
    correctIndex: 0,
    explanation:
      "The map locates nodes by key; the doubly linked list moves a node to the most-recent position and evicts the least-recent node in O(1). Production caches also need concurrency control, capacity policy, and memory accounting.",
  }),
  question({
    id: "ds-trie-prefix",
    skill: DATA_STRUCTURES,
    domain: "Memory & Data Structure Trade-offs",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "Autocomplete needs fast prefix lookup over many strings. What does a trie trade?",
    options: [
      "Prefix-time proportional to key length in exchange for potentially high node memory",
      "Constant memory in exchange for sorting all results",
      "Faster arbitrary numeric range queries",
      "Guaranteed compression of every key set",
    ],
    correctIndex: 0,
    explanation:
      "A trie follows one edge per prefix character, making lookup depend mostly on key length, but can create many nodes and pointers. Compressed/radix variants or finite-state structures may reduce memory depending on the dataset.",
  }),

  // JavaScript — 15 language and runtime questions.
  question({
    id: "js-promise-await",
    skill: JAVASCRIPT,
    domain: "Async Runtime & Reliability",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt: "Why does this code fail before parsing JSON?",
    codeSnippet:
      "async function load() {\n  const response = fetch('/api/items');\n  return response.json();\n}",
    options: [
      "`fetch` returns a promise; await it before calling `json()`",
      "Async functions cannot return objects",
      "`json()` is available only on strings",
      "The code needs a synchronous XMLHttpRequest",
    ],
    correctIndex: 0,
    explanation:
      "The `response` variable is a Promise, not a `Response`, until awaited. Await both the request and body parsing, then check `response.ok`; fetch generally resolves for HTTP error statuses.",
  }),
  question({
    id: "js-unhandled-promise",
    skill: JAVASCRIPT,
    domain: "Async Runtime & Reliability",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A fire-and-forget promise intermittently produces unhandled rejection warnings. What should the caller do?",
    options: [
      "Await it or attach an explicit rejection handler and define the failure policy",
      "Assume the runtime retries rejected promises",
      "Wrap the promise in `Boolean()`",
      "Disable all unhandled-rejection reporting",
    ],
    correctIndex: 0,
    explanation:
      "A rejected promise without an observed handler can become an unhandled rejection. Await work when it is part of the operation, or attach a deliberate error path for background work with observability and lifecycle ownership.",
  }),
  question({
    id: "js-abort-controller",
    skill: JAVASCRIPT,
    domain: "Async Runtime & Reliability",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "A search request becomes obsolete when the query changes. What helps cancel it?",
    options: [
      "Pass an `AbortSignal` from an `AbortController` and abort the previous request",
      "Clear the returned response object",
      "Set a global boolean after the request finishes",
      "Use `Promise.race` without stopping the network request",
    ],
    correctIndex: 0,
    explanation:
      "AbortController communicates cancellation to fetch and participating APIs, reducing wasted work. Still guard state updates because not every operation is cancellable, and treat abort as a distinct expected outcome rather than a user-visible server error.",
  }),
  question({
    id: "js-event-loop-blocking",
    skill: JAVASCRIPT,
    domain: "Async Runtime & Reliability",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "A CPU-heavy loop freezes a Node.js server's unrelated requests. Why?",
    options: [
      "Synchronous CPU work blocks the event loop; move it to worker threads/processes or chunk it",
      "Promises run on separate CPU cores automatically",
      "The event loop processes only file reads",
      "Increasing the HTTP timeout fixes event-loop starvation",
    ],
    correctIndex: 0,
    explanation:
      "JavaScript callbacks execute on the event-loop thread; a long synchronous task prevents other callbacks from running. Use worker threads for suitable CPU work or chunk cooperative tasks, and monitor event-loop delay.",
  }),
  question({
    id: "js-map-vs-object",
    skill: JAVASCRIPT,
    domain: "Data Semantics & Types",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A cache accepts arbitrary user-provided keys, including object keys. Which collection is designed for this?",
    options: [
      "`Map`, which supports arbitrary key types and explicit iteration semantics",
      "A plain object with unvalidated property assignment",
      "A JSON string",
      "An array indexed by the key's text length",
    ],
    correctIndex: 0,
    explanation:
      "`Map` supports keys of any value and avoids treating keys as object properties. Choose based on serialization, iteration, and memory needs; if using an object dictionary, use safe construction and consider prototype-key hazards.",
  }),
  question({
    id: "js-equality-coercion",
    skill: JAVASCRIPT,
    domain: "Data Semantics & Types",
    difficulty: "intermediate",
    type: "code-trace",
    prompt: "What does `0 === false` evaluate to?",
    options: ["true", "false", "undefined", "It throws"],
    correctIndex: 1,
    explanation:
      "Strict equality does not coerce operands, and a number is not the same type/value as a boolean. Prefer explicit conversions at boundaries rather than relying on loose equality coercion.",
  }),
  question({
    id: "js-nullish-default",
    skill: JAVASCRIPT,
    domain: "Data Semantics & Types",
    difficulty: "intermediate",
    type: "code-trace",
    prompt: "What does `0 ?? 10` evaluate to?",
    options: ["0", "10", "null", "It throws"],
    correctIndex: 0,
    explanation:
      "Nullish coalescing uses the right-hand value only for `null` or `undefined`; zero is preserved. This differs from `||`, which treats all falsy values as absent.",
  }),
  question({
    id: "js-structured-clone",
    skill: JAVASCRIPT,
    domain: "Data Semantics & Types",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A UI needs an immutable update to a nested plain-data object. What is the key concern?",
    options: [
      "Copy each modified path while preserving untouched references; choose a serialization/clone method only if its data limits fit",
      "Mutate the original and rely on React to detect every nested change",
      "Use JSON stringify for any object including functions and cyclic graphs",
      "Deep-clone the entire application state on every keystroke",
    ],
    correctIndex: 0,
    explanation:
      "Path copying preserves immutability while limiting allocation and supporting referential comparisons. Generic deep cloning can be expensive and may lose unsupported values; use it only when the data model and performance profile justify it.",
  }),
  question({
    id: "js-prototype-pollution-boundary",
    skill: JAVASCRIPT,
    domain: "Data Semantics & Types",
    difficulty: "senior-bar",
    type: "bug-diagnosis",
    prompt:
      "A merge helper copies arbitrary parsed keys into a normal object. What defensive design is appropriate?",
    options: [
      "Validate allowed keys and use safe own-property handling or a null-prototype dictionary",
      "Trust all JSON keys because JSON cannot contain objects",
      "Disable strict mode",
      "Call `toString()` on every key",
    ],
    correctIndex: 0,
    explanation:
      "Untrusted keys can interact with object prototypes in unsafe merge logic. Allowlist the schema, use safe own-property checks or suitable map structures, and avoid generic recursive merges across trust boundaries.",
  }),
  question({
    id: "js-event-listener-cleanup",
    skill: JAVASCRIPT,
    domain: "Browser & Service Lifecycle",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "A single-page app registers a resize listener on every mount. What prevents duplicate work and leaks?",
    options: [
      "Remove the same listener during component/effect cleanup",
      "Create a new anonymous callback for removal",
      "Reload the page after every resize",
      "Store the listener only in CSS",
    ],
    correctIndex: 0,
    explanation:
      "Listeners retain callbacks and can accumulate if not removed. Keep a stable handler reference, pair registration with cleanup, and use an AbortSignal when the API supports scoped listener lifetime.",
  }),
  question({
    id: "js-stream-backpressure",
    skill: JAVASCRIPT,
    domain: "Browser & Service Lifecycle",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A Node.js writable stream signals `write()` returned false. What should the producer do?",
    options: [
      "Pause production until the stream emits `drain` or use pipeline backpressure handling",
      "Keep writing without a limit",
      "Close the process immediately",
      "Convert all chunks to one giant string",
    ],
    correctIndex: 0,
    explanation:
      "A false return indicates the internal buffer is full; ignoring it can grow memory without bound. Respect `drain` or use `stream.pipeline`/async iteration so pressure propagates upstream and errors are handled.",
  }),
  question({
    id: "js-env-secret",
    skill: JAVASCRIPT,
    domain: "Browser & Service Lifecycle",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "A browser bundle needs an API credential. Which statement is correct?",
    options: [
      "Any value shipped to the browser is public; keep private credentials on a server",
      "Environment variables are encrypted after bundling",
      "Minification makes the key secret",
      "A hidden input prevents users from reading it",
    ],
    correctIndex: 0,
    explanation:
      "Client code and configuration are inspectable by users. Keep privileged credentials server-side, authorize requests there, and use narrowly scoped public keys only when the provider explicitly supports them.",
  }),
  question({
    id: "js-cors-boundary",
    skill: JAVASCRIPT,
    domain: "Browser & Service Lifecycle",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A frontend request is blocked by CORS. What does changing CORS policy actually control?",
    options: [
      "Which browser origins may read responses; it is not a substitute for server authentication or authorization",
      "Which users are authenticated by the database",
      "Whether a server-side client can make network requests",
      "Whether the API encrypts data at rest",
    ],
    correctIndex: 0,
    explanation:
      "CORS is a browser-enforced cross-origin response policy. Configure only intended origins and methods, but still enforce authorization on every server request because non-browser clients are not constrained by CORS.",
  }),
  question({
    id: "js-web-vitals",
    skill: JAVASCRIPT,
    domain: "Browser & Service Lifecycle",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A route feels slow despite a fast API response. Which measurement helps find main-thread rendering cost?",
    options: [
      "Profile long tasks and rendering phases, and track user-centric performance metrics",
      "Measure only server database CPU",
      "Count source-code lines",
      "Disable the browser performance timeline",
    ],
    correctIndex: 0,
    explanation:
      "Fast network timing does not imply a responsive UI; parsing, scripting, layout, and hydration can dominate. Use browser performance traces and field metrics, then optimize the measured bottleneck.",
  }),
  question({
    id: "js-module-singleton",
    skill: JAVASCRIPT,
    domain: "Browser & Service Lifecycle",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A module-level cache is assumed to be per user in a multi-tenant Node process. What is the risk?",
    options: [
      "The module instance is shared across requests, so unscoped cached data can cross user boundaries",
      "Node creates a new module for every request",
      "Module variables are automatically encrypted",
      "Caches cannot store objects",
    ],
    correctIndex: 0,
    explanation:
      "Long-lived server processes reuse module state across requests. Partition cache keys by authorized scope and clear lifecycle-specific data; never rely on process memory as an implicit per-user boundary.",
  }),

  // Docker — 15 production questions.
  question({
    id: "docker-layer-cache",
    skill: DOCKER,
    domain: "Images & Build Reproducibility",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt:
      "A source edit causes dependency installation to rerun on every build. What Dockerfile ordering helps?",
    options: [
      "Copy dependency manifests and install before copying frequently changing application source",
      "Copy the entire repository before every command",
      "Disable all build cache",
      "Use a different package lock on each build",
    ],
    correctIndex: 0,
    explanation:
      "Docker reuses layers when their inputs are unchanged. Copying stable lockfiles before frequently edited source allows dependency layers to remain cached while preserving reproducible installs.",
  }),
  question({
    id: "docker-multistage",
    skill: DOCKER,
    domain: "Images & Build Reproducibility",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "Why use a multi-stage build for a compiled service?",
    options: [
      "Keep compilers and build tooling out of the smaller runtime image",
      "Make source code execute without a runtime",
      "Share the host filesystem with every container",
      "Disable image-layer caching",
    ],
    correctIndex: 0,
    explanation:
      "A build stage can contain compilers and dependencies while the final stage copies only runtime artifacts. This can reduce attack surface and image size; verify required shared libraries and certificates remain present.",
  }),
  question({
    id: "docker-nonroot",
    skill: DOCKER,
    domain: "Images & Build Reproducibility",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "What is a key benefit of running the application as a non-root container user?",
    options: [
      "It limits privileges available after an application compromise",
      "It encrypts all container traffic",
      "It prevents every filesystem write",
      "It removes the need for image updates",
    ],
    correctIndex: 0,
    explanation:
      "A non-root user reduces the impact of privilege escalation inside the container. Pair it with least-privilege capabilities, read-only filesystems where possible, and proper ownership for required writable paths.",
  }),
  question({
    id: "docker-reproducible-tags",
    skill: DOCKER,
    domain: "Images & Build Reproducibility",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt: "Why can a mutable base-image tag weaken reproducibility?",
    options: [
      "The same tag can resolve to different image contents over time",
      "Tags prevent container startup",
      "Mutable tags disable checksums",
      "Tags control the container's CPU scheduling",
    ],
    correctIndex: 0,
    explanation:
      "A mutable tag is a pointer that can move, so rebuilding later may produce different inputs. Pin digests where appropriate, update them through a deliberate process, and scan refreshed images rather than freezing vulnerable dependencies forever.",
  }),
  question({
    id: "docker-secret-build-arg",
    skill: DOCKER,
    domain: "Images & Build Reproducibility",
    difficulty: "senior-bar",
    type: "bug-diagnosis",
    prompt:
      "A private package token was passed as a Docker build argument and appears in image history. What should replace it?",
    options: [
      "A build secret mechanism that does not persist the credential in layers",
      "A longer build argument",
      "A comment containing the token",
      "A runtime environment variable committed to the image",
    ],
    correctIndex: 0,
    explanation:
      "Build arguments and environment variables can be exposed through image metadata or layers. Use the builder's secret mount mechanism, restrict the secret's scope, and rotate any credential that has already been embedded.",
  }),
  question({
    id: "docker-healthcheck",
    skill: DOCKER,
    domain: "Runtime & Orchestration",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "What should a container health check represent?",
    options: [
      "Whether the service can perform its essential work, with bounded timeout and sensible intervals",
      "Whether the container process exists only",
      "Whether every optional dependency is perfect",
      "Whether the image built on a developer laptop",
    ],
    correctIndex: 0,
    explanation:
      "A process can exist while the service is wedged, but an overly broad check can cause restart storms during dependency incidents. Check the right readiness/liveness condition, bound probes, and distinguish restart decisions from traffic admission.",
  }),
  question({
    id: "docker-signal-pid1",
    skill: DOCKER,
    domain: "Runtime & Orchestration",
    difficulty: "advanced",
    type: "bug-diagnosis",
    prompt:
      "A container ignores SIGTERM and is force-killed after the grace period. What should be reviewed?",
    options: [
      "Whether the application receives signals as PID 1 and performs bounded graceful shutdown",
      "The image's display name",
      "Whether EXPOSE is present",
      "The Dockerfile line-ending style only",
    ],
    correctIndex: 0,
    explanation:
      "PID 1 has special signal/reaping behavior in containers. Use exec-form entrypoints or a suitable init, handle SIGTERM, stop accepting work, drain within the grace period, and close resources.",
  }),
  question({
    id: "docker-resource-limits",
    skill: DOCKER,
    domain: "Runtime & Orchestration",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "Why set realistic CPU and memory limits for a service container?",
    options: [
      "To bound resource consumption and expose capacity behavior under contention",
      "To guarantee zero latency",
      "To make the process use every assigned byte",
      "To replace application-level timeouts",
    ],
    correctIndex: 0,
    explanation:
      "Resource limits improve isolation and make scheduling/capacity behavior explicit. Too-low limits can throttle or OOM-kill the service; measure under realistic load and configure graceful overload behavior.",
  }),
  question({
    id: "docker-health-vs-ready",
    skill: DOCKER,
    domain: "Runtime & Orchestration",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A process is alive but still warming its cache. Which signal should a load balancer use before sending traffic?",
    options: [
      "A readiness signal distinct from basic process liveness",
      "The image build status",
      "The container ID length",
      "A liveness check that always returns success",
    ],
    correctIndex: 0,
    explanation:
      "Liveness asks whether a process should be restarted; readiness asks whether it should receive traffic. Separate them to avoid routing to an unready instance or restarting a healthy process merely because a dependency is temporarily unavailable.",
  }),
  question({
    id: "docker-compose-dependency",
    skill: DOCKER,
    domain: "Networking & Operations",
    difficulty: "intermediate",
    type: "bug-diagnosis",
    prompt:
      "An API container starts before its database is ready and exits. What is the robust application behavior?",
    options: [
      "Retry connection with bounded backoff and fail clearly if the startup deadline expires",
      "Assume container start order means database readiness",
      "Retry instantly forever",
      "Hard-code the database container IP",
    ],
    correctIndex: 0,
    explanation:
      "Startup ordering does not guarantee service readiness, and container IPs can change. Use service DNS, readiness/health mechanisms, and bounded retries; the application should handle dependency recovery after startup too.",
  }),
  question({
    id: "docker-network-service-name",
    skill: DOCKER,
    domain: "Networking & Operations",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "How should one container address another in a Compose network?",
    options: [
      "Use the service name and container port on the shared network",
      "Use the other container's changing private IP",
      "Use localhost, which always means the peer container",
      "Use the host's public IP for every internal request",
    ],
    correctIndex: 0,
    explanation:
      "Compose provides service-name DNS on its network. `localhost` refers to the current container, while published host ports are for host/external access and are not generally needed for peer communication.",
  }),
  question({
    id: "docker-logging-stdout",
    skill: DOCKER,
    domain: "Networking & Operations",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "Where should a conventional containerized application send operational logs?",
    options: [
      "To stdout/stderr so the runtime logging driver can collect them",
      "Only to an unmounted file inside the container",
      "To a temporary directory that is deleted on restart",
      "Into the image layer during build",
    ],
    correctIndex: 0,
    explanation:
      "The container runtime can capture stdout/stderr and route logs centrally. Use structured, redacted logs and understand retention/backpressure; do not assume the container filesystem is durable.",
  }),
  question({
    id: "docker-volume-persistence",
    skill: DOCKER,
    domain: "State & Security",
    difficulty: "intermediate",
    type: "architecture-tradeoff",
    prompt: "A database container is recreated and its data disappears. What was missing?",
    options: [
      "A persistent volume mounted to the database's data directory",
      "An EXPOSE declaration",
      "A larger container name",
      "A second application process",
    ],
    correctIndex: 0,
    explanation:
      "The writable container layer is ephemeral. Mount a persistent volume, back it up, and test restore procedures; a volume alone is not a backup or a guarantee against corruption.",
  }),
  question({
    id: "docker-readonly-root",
    skill: DOCKER,
    domain: "State & Security",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A service can run with a read-only container root filesystem. How should temporary writes be handled?",
    options: [
      "Mount narrowly scoped writable temporary paths and keep application state external",
      "Disable all filesystem permissions on the host",
      "Write into the image layer at runtime",
      "Run as root to bypass the restriction",
    ],
    correctIndex: 0,
    explanation:
      "A read-only root reduces persistence and tampering opportunities. Provide explicit writable tmpfs/volume mounts only where needed, and keep durable application data in managed external storage.",
  }),
  question({
    id: "docker-image-scan",
    skill: DOCKER,
    domain: "State & Security",
    difficulty: "advanced",
    type: "architecture-tradeoff",
    prompt:
      "A base image scan reports a critical package vulnerability. What is the responsible next step?",
    options: [
      "Verify reachability and fixed versions, update/rebuild, and validate the application before rollout",
      "Ignore all scanner findings permanently",
      "Remove the scanner from CI",
      "Expose the vulnerable package version in a public endpoint",
    ],
    correctIndex: 0,
    explanation:
      "Triage severity, exposure, and available fixes, then rebuild from a patched base and run tests/scans before deployment. Record exceptions with an owner and expiry; scanning complements, not replaces, dependency and runtime controls.",
  }),
];

type ExtensionSeed = readonly [
  id: string,
  domain: string,
  prompt: string,
  answer: string,
  explanation: string,
];
type ExtensionPack = {
  skill: string;
  distractors: readonly [string, string, string];
  seeds: readonly ExtensionSeed[];
};

function seed(
  id: string,
  domain: string,
  prompt: string,
  answer: string,
  explanation: string,
): ExtensionSeed {
  return [id, domain, prompt, answer, explanation];
}

const EXTENSION_PACKS: readonly ExtensionPack[] = [
  {
    skill: ML,
    distractors: [
      "Tune against the held-out labels until the score improves",
      "Choose the most complex model before checking a baseline",
      "Treat one aggregate score as proof of production quality",
    ],
    seeds: [
      seed(
        "grouped-time-split",
        "Evaluation & Leakage",
        "A Machine Learning model predicts delivery delays, and the same route appears on both sides of a random train/test split. Which evaluation change is strongest?",
        "Split by time or route group so related examples cannot leak across partitions",
        "A grouped or time-aware split better matches the deployment boundary and prevents near-duplicate route history from inflating evaluation.",
      ),
      seed(
        "calibration",
        "Evaluation & Leakage",
        "A calibrated-risk feature uses a model whose 0.8 scores are correct only half the time. What should the team check?",
        "Measure calibration on held-out data and recalibrate using a separate validation set",
        "Calibration measures whether predicted probabilities match observed frequencies; use data separate from final evaluation to avoid tuning on the test set.",
      ),
      seed(
        "class-imbalance",
        "Evaluation & Leakage",
        "A fraud classifier reports 99% accuracy while missing most fraud cases. What should guide model selection?",
        "Inspect class-specific precision and recall and choose a threshold for the real error costs",
        "Accuracy hides minority-class failures. Choose metrics and thresholds based on false-positive and false-negative costs, then validate them on representative data.",
      ),
      seed(
        "data-drift",
        "Model Operations",
        "A Machine Learning service's input distributions change after a new customer segment launches. What is the useful response?",
        "Monitor feature and outcome drift, compare cohorts, and trigger a reviewed retraining decision",
        "Distribution changes can invalidate model assumptions. Monitor inputs and delayed outcomes, investigate segment effects, and retrain only after validation.",
      ),
      seed(
        "threshold-cost",
        "Model Operations",
        "A ranking model has limited review capacity and false positives are expensive. How should the decision threshold be chosen?",
        "Tune the threshold against an explicit review-capacity and error-cost objective",
        "The threshold is a product and operations decision as well as a model metric; measure the precision/recall trade-off at the available capacity.",
      ),
      seed(
        "feature-missingness",
        "Features & Data Quality",
        "A feature is absent more often for older records than recent ones. What should happen before imputation?",
        "Measure missingness by cohort and determine whether absence itself carries meaning",
        "Missingness can encode data collection changes or population differences. Understand its mechanism before choosing an imputation strategy.",
      ),
      seed(
        "embedding-version",
        "Features & Data Quality",
        "A retrieval pipeline changes embedding models but keeps the old vector index. What is the safe migration?",
        "Version the embedding space and rebuild or dual-read indexes before switching traffic",
        "Vectors from different models are not generally comparable. Version the index, re-embed documents, and cut over only after retrieval quality checks.",
      ),
      seed(
        "retrieval-recall",
        "Model Quality & Retrieval",
        "A retrieval-augmented answer misses relevant documents despite fluent generation. Which measurement isolates the first failure?",
        "Evaluate retrieval recall and ranking on labeled queries before changing generation",
        "Measure each pipeline stage separately. Better retrieval can fix missing context, while generation changes cannot recover documents never retrieved.",
      ),
      seed(
        "generation-grounding",
        "Model Quality & Retrieval",
        "A language model cites a retrieved passage that does not support its claim. What should be tested?",
        "Score claim-to-source support and abstention behavior on adversarial and ordinary examples",
        "Citation presence alone does not establish grounding. Evaluate whether each claim follows from its source and whether the model abstains when evidence is weak.",
      ),
      seed(
        "training-serving-skew",
        "Training & Serving",
        "A Machine Learning model performs well offline but fails after deployment because feature transformations differ. What prevents recurrence?",
        "Share versioned preprocessing code and compare training and serving feature values",
        "Training-serving skew changes the model's inputs. Reuse transformation logic where possible and monitor parity on representative production events.",
      ),
      seed(
        "reproducible-run",
        "Training & Serving",
        "Two training runs produce different results and the experiment cannot be reproduced. What should be recorded?",
        "Pin data and code versions, random seeds, configuration, and dependency versions",
        "Reproducibility requires the full experiment context, not only a seed. Track data snapshots, code, configuration, environment, and artifacts.",
      ),
      seed(
        "latency-budget",
        "Serving & Performance",
        "A model endpoint exceeds its latency SLO when batch size grows. Which investigation comes first?",
        "Profile preprocessing, model execution, and network time separately under realistic load",
        "Stage-level profiling identifies the bottleneck before selecting batching, caching, or a smaller model; measure tail latency, not only averages.",
      ),
      seed(
        "canary-model",
        "Serving & Performance",
        "A new model version has a small offline gain but unknown production behavior. How should it be released?",
        "Use a bounded canary with guardrail metrics and a clear rollback threshold",
        "A canary limits exposure while real traffic reveals latency and cohort effects. Define safety metrics and rollback criteria before expanding traffic.",
      ),
      seed(
        "privacy-training",
        "Safety & Governance",
        "A training export includes direct identifiers that are not needed for prediction. What is the responsible action?",
        "Remove or protect unnecessary identifiers and document the approved data purpose",
        "Data minimization reduces privacy risk. Keep only features justified by the task, apply access controls, and document retention and permitted use.",
      ),
      seed(
        "gradient-instability",
        "Safety & Governance",
        "A deep model's training loss becomes NaN after several updates. What debugging step gives the most signal?",
        "Check input ranges, loss values, and gradient norms before changing optimizer settings",
        "Trace the numerical path from inputs through loss and gradients. This isolates invalid data or exploding values before tuning hyperparameters.",
      ),
    ],
  },
  {
    skill: SQL,
    distractors: [
      "Add DISTINCT to hide the symptom without checking row cardinality",
      "Disable constraints and rely on callers to preserve data",
      "Concatenate literal input into SQL and skip plan review",
    ],
    seeds: [
      seed(
        "sql-sargable-filter",
        "Query Plans & Indexes",
        "A SQL query filters millions of rows with `DATE(created_at) = ?` and ignores the timestamp index. What change helps?",
        "Use a half-open timestamp range so the indexed column remains searchable",
        "Applying a function to every indexed value can prevent an index seek. A range from the start to the next period preserves sargability.",
      ),
      seed(
        "sql-composite-index",
        "Query Plans & Indexes",
        "A SQL endpoint filters by tenant and status, then orders by creation time. What index should be evaluated?",
        "A composite index aligned with equality filters followed by the ordering column",
        "Index order should reflect the query's predicates and sort. Confirm with the query plan and write-cost measurements rather than adding indexes blindly.",
      ),
      seed(
        "sql-null-anti-join",
        "Query Semantics",
        "A SQL `NOT IN` filter unexpectedly returns no rows when the subquery contains NULL. What is a safer pattern?",
        "Use `NOT EXISTS` with an explicit correlation to the outer row",
        "NULL makes comparisons in `NOT IN` unknown. `NOT EXISTS` expresses the anti-join directly and can handle nullable values predictably.",
      ),
      seed(
        "sql-left-join-filter",
        "Query Semantics",
        "A SQL LEFT JOIN loses rows without a matching child after a child predicate is added. Where should the predicate go?",
        "Place the optional-child predicate in the JOIN condition when unmatched parents must remain",
        "A WHERE condition on the right table rejects NULL-extended rows and effectively turns the outer join into an inner join.",
      ),
      seed(
        "sql-join-fanout",
        "Query Semantics",
        "A SQL report's totals multiply after joining two one-to-many tables. What should be checked first?",
        "Verify each join's cardinality and aggregate each child relation at the intended grain",
        "Joining two many-side relations can create a cross-product per parent. Establish the report grain and aggregate each relation before combining totals.",
      ),
      seed(
        "sql-transaction-isolation",
        "Transactions & Consistency",
        "Two SQL transactions both read stock as one and each decrement it, producing negative inventory. What control fits?",
        "Use an atomic conditional update or a suitable lock/isolation strategy",
        "A read-then-write sequence can race. Make the invariant part of an atomic update or use locking and retry handling appropriate to the database.",
      ),
      seed(
        "sql-deadlock-retry",
        "Transactions & Consistency",
        "A SQL transaction deadlocks while updating accounts in opposite orders. What reduces recurrence?",
        "Acquire row locks in a consistent order and retry only the aborted transaction safely",
        "Consistent lock ordering reduces cycles. Deadlock victims should retry with bounded backoff and idempotent transaction behavior.",
      ),
      seed(
        "sql-keyset-pagination",
        "Transactions & Consistency",
        "A SQL feed uses large OFFSET values and shifts as new rows arrive. What is a stable alternative?",
        "Use keyset pagination over a unique, indexed ordering tuple",
        "Keyset cursors seek after the last observed key, avoiding large offset scans and position shifts when rows are inserted.",
      ),
      seed(
        "sql-injection-parameters",
        "Schema & Security",
        "A SQL search endpoint inserts a user string into a query expression. What prevents injection?",
        "Bind the value as a parameter and allowlist any dynamic identifier separately",
        "Parameterized queries separate data from SQL syntax. Identifiers cannot usually be bound, so choose them from a strict allowlist.",
      ),
      seed(
        "sql-online-migration",
        "Schema & Security",
        "A SQL table must rename a column while older application instances remain active. Which rollout is safer?",
        "Add the new column, dual-write and backfill, switch readers, then remove the old column later",
        "An expand-and-contract migration supports mixed application versions and allows validation before destructive cleanup.",
      ),
      seed(
        "sql-idempotent-upsert",
        "Schema & Security",
        "A SQL consumer may process the same event twice. How can it avoid duplicate rows?",
        "Enforce a unique business key and use an atomic upsert or deduplication transaction",
        "A database uniqueness constraint is the final concurrency guard. Handle conflicts atomically and define whether retries update or preserve existing data.",
      ),
      seed(
        "sql-explain-analyze",
        "Performance & Operations",
        "A SQL query slows after a data distribution change although its text is unchanged. What should be inspected?",
        "Compare actual and estimated rows in the execution plan and refresh relevant statistics if stale",
        "Plan estimates depend on statistics and distribution. Inspect the executed plan before forcing an index or changing the query.",
      ),
      seed(
        "sql-materialized-view",
        "Performance & Operations",
        "A SQL dashboard repeatedly computes an expensive aggregate with a known freshness allowance. What trade-off fits?",
        "Use a refreshed materialized aggregate and make its staleness contract visible",
        "Precomputed results trade freshness and storage for lower read cost. Set a refresh policy and expose the allowed lag to consumers.",
      ),
      seed(
        "sql-connection-pool",
        "Performance & Operations",
        "A SQL service opens a new connection for every request and exhausts database slots. What should change?",
        "Use a bounded connection pool with timeouts and size it against database capacity",
        "Pooling reuses connections and caps concurrency. Bound waits and account for all service replicas so the aggregate pool does not overload the database.",
      ),
      seed(
        "sql-backup-restore",
        "Performance & Operations",
        "A SQL backup job reports success, but the team has never tested recovery. What is the next operational check?",
        "Restore a copy and measure recovery time and data-point objectives",
        "A backup is useful only if it can be restored. Test integrity, access, recovery time, and the achievable point-in-time recovery window.",
      ),
    ],
  },
  {
    skill: TS_REACT,
    distractors: [
      "Add a type assertion and skip the runtime state or lifecycle check",
      "Force a full-page rerender to hide the component-level behavior",
      "Suppress the warning and keep the same state ownership",
    ],
    seeds: [
      seed(
        "react-discriminated-union",
        "Types & State",
        "A TypeScript API result has `loading`, `data`, and `error` fields that can conflict. What type shape prevents invalid states?",
        "Use a discriminated union keyed by status so each state carries only its valid fields",
        "A discriminant lets TypeScript narrow the result and makes impossible combinations unrepresentable at compile time.",
      ),
      seed(
        "react-runtime-boundary",
        "Types & State",
        "A React form receives JSON from an untyped endpoint despite a TypeScript interface. Where should shape validation occur?",
        "Validate the unknown response at the network boundary before storing it as trusted state",
        "TypeScript types are erased at runtime. Parse or validate external data before application code relies on the declared shape.",
      ),
      seed(
        "react-effect-race",
        "Rendering & Effects",
        "A React search displays results for an older query after a slower request finishes last. What should the effect do?",
        "Abort the prior request or ignore stale results using an effect-local request identity",
        "Out-of-order responses can overwrite newer state. Cancel when possible and guard state updates for requests no longer associated with current inputs.",
      ),
      seed(
        "react-effect-loop",
        "Rendering & Effects",
        "A React effect refetches continuously because an object dependency is recreated on each render. What is the right fix?",
        "Depend on stable primitive inputs or memoize the object at the point that owns its identity",
        "Effects compare dependencies by identity. Stabilize only the values that truly need stable identity and avoid hiding missing dependencies.",
      ),
      seed(
        "react-list-key",
        "Rendering & Effects",
        "A React list reorders while each row contains local input state. Which key avoids state moving to another row?",
        "Use a stable key derived from the item identity, not its current array index",
        "Keys associate rendered instances with logical items. Index keys can attach state to the wrong item after insertions or reordering.",
      ),
      seed(
        "react-state-batching",
        "Async UI & Data",
        "A React counter's two updates in one event increase it by only one. What update form preserves both increments?",
        "Use functional state updates that compute each next value from the queued previous value",
        "Functional updates avoid stale captured state and compose correctly when multiple updates are batched.",
      ),
      seed(
        "react-optimistic-rollback",
        "Async UI & Data",
        "A React optimistic save fails after updating the screen. What should the UI do?",
        "Restore or refetch authoritative state and show the failed save instead of leaving a false success",
        "Optimistic state is provisional. Reconcile from a snapshot or server response and communicate failure so the UI does not mislead the user.",
      ),
      seed(
        "react-server-client-secret",
        "Async UI & Data",
        "A React route needs a private API credential. Where should the credential be used?",
        "Keep it in an authorized server function and return only the data the client needs",
        "Client bundles and rendered HTML are public. Keep credentials server-side and enforce authorization for every sensitive operation.",
      ),
      seed(
        "react-error-boundary",
        "Reliability & Accessibility",
        "A React widget can fail without taking down the application shell. What recovery mechanism fits?",
        "Place an error boundary around the widget and provide a reset or retry path",
        "A scoped error boundary contains rendering failures and offers recovery. Async operations still need explicit error states.",
      ),
      seed(
        "react-focus-dialog",
        "Reliability & Accessibility",
        "A React modal blocks pointer interaction but allows keyboard focus behind it. What is missing?",
        "Manage focus entry, containment, Escape behavior, and focus restoration on close",
        "A dialog needs a complete keyboard focus lifecycle and an accessible name; a visual overlay alone does not make it modal.",
      ),
      seed(
        "react-controlled-form",
        "Forms & Performance",
        "A React text field reverts after every keystroke. What should its change handler update?",
        "Update the state value that controls the input from the current change event",
        "A controlled input renders the supplied state. If the handler leaves that state unchanged, React restores the previous value.",
      ),
      seed(
        "react-memo-profile",
        "Forms & Performance",
        "A team wants to wrap every React component in `memo`. What is the best first step?",
        "Profile representative interactions and memoize only measured expensive paths with stable props",
        "Memoization has comparison and maintenance costs. Measure the actual hot path and preserve correctness rather than adding it by default.",
      ),
      seed(
        "react-context-rerender",
        "Forms & Performance",
        "A React context update rerenders unrelated screens because one provider owns many changing values. What can reduce the work?",
        "Split contexts by update frequency or move state closer to the components that consume it",
        "Broad context values notify all consumers. Narrow ownership and subscriptions before resorting to memoization.",
      ),
      seed(
        "react-hydration-mismatch",
        "Forms & Performance",
        "A React server-rendered page differs on hydration because it reads the current time during render. What is safer?",
        "Render deterministic initial content and read client-only values after hydration when appropriate",
        "The server and first client render must agree. Defer nondeterministic browser data or pass a stable value into both render paths.",
      ),
      seed(
        "react-accessible-status",
        "Forms & Performance",
        "A React form displays an async save result visually but assistive technology misses the update. What should be added?",
        "Expose the changing status through a concise live region with an appropriate announcement role",
        "Dynamic feedback needs semantic announcement without stealing focus. Use a status or alert role according to urgency.",
      ),
    ],
  },
  {
    skill: SYSTEM_DESIGN,
    distractors: [
      "Retry without a deadline or idempotency rule",
      "Scale one component and leave the queue or dependency unbounded",
      "Return success before the durable operation is confirmed",
    ],
    seeds: [
      seed(
        "api-rate-limit",
        "API Reliability",
        "A public API receives bursts from one client that starve other tenants. What control is appropriate?",
        "Apply a per-tenant rate limit with a documented quota and retry signal",
        "Per-tenant limits isolate noisy neighbors. Return a clear retry signal and monitor legitimate traffic so limits do not silently break clients.",
      ),
      seed(
        "api-idempotent-write",
        "API Reliability",
        "A create-payment request may be retried after a network timeout. What makes the contract safe?",
        "Accept a stable idempotency key and persist the operation result atomically",
        "A stable key maps retries to one durable operation. Define key scope, payload conflicts, and retention so duplicate effects are prevented.",
      ),
      seed(
        "api-deadline-propagation",
        "API Reliability",
        "A request fans out to three sequential services under a one-second client deadline. How should timeouts work?",
        "Propagate the deadline and assign bounded downstream budgets that leave response time",
        "Per-call unbounded waits can exceed the caller's useful deadline. Propagate remaining budget and stop work that cannot meet it.",
      ),
      seed(
        "api-pagination",
        "API Contracts",
        "A large API collection changes while clients page through it. Which pagination contract stays more stable?",
        "Use an opaque keyset cursor built from a deterministic unique ordering tuple",
        "Keyset pagination avoids large offsets and shifts caused by inserts. Validate cursors and preserve authorization on every page.",
      ),
      seed(
        "api-version-evolution",
        "API Contracts",
        "Mobile clients update slowly while an API response field must change. What rollout is safer?",
        "Add a compatible field, measure adoption, and deprecate the old contract on a stated schedule",
        "Additive changes support independently deployed clients. Measure usage and communicate deprecation before removing the old field.",
      ),
      seed(
        "queue-outbox",
        "Queues & Consistency",
        "A database update and event publication must survive a process crash without diverging. Which pattern helps?",
        "Write an outbox event in the same transaction and relay it asynchronously",
        "The outbox makes the state change and publish intent atomic. Consumers should still handle at-least-once delivery idempotently.",
      ),
      seed(
        "queue-backpressure",
        "Queues & Consistency",
        "Producers repeatedly outpace consumers and queue age grows. What design response is required?",
        "Bound queue capacity and define backpressure, load shedding, or controlled scaling",
        "Unbounded queues turn overload into memory use and unbounded latency. Make admission policy and queue-age alarms explicit.",
      ),
      seed(
        "queue-ordering",
        "Queues & Consistency",
        "Events for each account must remain ordered while different accounts process concurrently. How should the stream be partitioned?",
        "Partition by account key and preserve order within each partition",
        "A stable entity key preserves per-account order while allowing parallel work across accounts; monitor hot keys and sequence gaps.",
      ),
      seed(
        "cache-invalidation",
        "Data & Scaling",
        "A profile update must become visible in cached reads within five seconds. What should the design define?",
        "Specify a measurable staleness bound and use invalidation or versioning that meets it",
        "Cache correctness needs an explicit freshness contract. Choose invalidation, short TTLs, or version checks and measure actual staleness.",
      ),
      seed(
        "tenant-sharding",
        "Data & Scaling",
        "A multi-tenant store may need sharding as tenants grow. What should guide the shard key?",
        "Model access patterns and tenant skew, then choose a key that supports locality and rebalancing",
        "Shard keys affect distribution, hot spots, cross-shard operations, and tenant isolation. Test with realistic tenant sizes before committing.",
      ),
      seed(
        "dependency-circuit-breaker",
        "Data & Scaling",
        "A failing downstream service causes requests to pile up. What does a circuit breaker add?",
        "Fail fast after a threshold and allow controlled probes during recovery",
        "A breaker limits repeated calls during failure and gives the dependency time to recover. Pair it with timeouts and meaningful fallback semantics.",
      ),
      seed(
        "bulkhead-isolation",
        "Security & Operations",
        "A slow report service consumes every worker needed by checkout requests. What isolation helps?",
        "Use separate bounded concurrency pools or queues for independent workloads",
        "Bulkheads prevent one dependency from exhausting all shared capacity. Set limits from measured resource budgets and monitor saturation.",
      ),
      seed(
        "authorization-boundary",
        "Security & Operations",
        "An API receives a tenant ID in the request body. How should ownership be enforced?",
        "Derive the actor from authentication and verify access to the requested tenant resource server-side",
        "Client-supplied identifiers are not proof of ownership. Authorize the authenticated actor against the resource at the server boundary.",
      ),
      seed(
        "slo-alerting",
        "Security & Operations",
        "An API has a latency SLO but pages operators for every brief spike. What improves the alert?",
        "Alert on sustained error-budget burn while keeping a fast symptom dashboard",
        "SLO burn alerts balance urgency and duration. Pair them with user-impact metrics and drill-down signals instead of paging on every transient sample.",
      ),
      seed(
        "schema-rollout",
        "Security & Operations",
        "Two service versions overlap during a database schema rollout. What migration sequence is safest?",
        "Expand the schema, deploy compatible readers and writers, migrate data, then contract later",
        "Expand-and-contract supports mixed versions and provides a rollback window before removing old schema behavior.",
      ),
    ],
  },
  {
    skill: DATA_STRUCTURES,
    distractors: [
      "Add a nested scan over every input pair without checking constraints",
      "Sort the full input again inside each loop iteration",
      "Replace the invariant with special cases and no correctness argument",
    ],
    seeds: [
      seed(
        "binary-search-boundary",
        "Search & Ordering",
        "A binary search misses the first item satisfying a predicate when duplicates exist. What should its loop maintain?",
        "Maintain a half-open search interval and return the first index that satisfies the monotone predicate",
        "A clear interval invariant handles duplicate boundaries without off-by-one ambiguity; test empty, singleton, and all-matching inputs.",
      ),
      seed(
        "hash-key-equality",
        "Search & Ordering",
        "A hash map lookup fails for two logically equal composite keys created separately. What must the key contract guarantee?",
        "Equal keys must produce equal hashes and stable equality while stored",
        "Hash tables use the hash to find a bucket and equality to confirm a key. Mutating a key after insertion breaks that contract.",
      ),
      seed(
        "sliding-window",
        "Search & Ordering",
        "A subarray task asks for the longest window meeting a monotone sum constraint with nonnegative values. Which pattern fits?",
        "Expand and shrink a sliding window while maintaining the current sum and boundary invariant",
        "Nonnegative values make the window condition monotone, allowing both pointers to move forward for linear work.",
      ),
      seed(
        "two-pointer-sorted",
        "Graphs & Traversal",
        "Two sorted arrays must be compared for a pair meeting a target sum. How can the search avoid checking every pair?",
        "Move the lower or higher pointer according to whether the current sum is below or above target",
        "Sorted order lets each pointer movement eliminate a range of impossible pairs, giving linear rather than quadratic scanning.",
      ),
      seed(
        "bfs-shortest-path",
        "Graphs & Traversal",
        "A graph has unweighted edges and the task asks for the fewest hops from one node. Which traversal gives shortest paths?",
        "Use breadth-first search with a visited set when nodes are first enqueued",
        "BFS explores by distance layers, so first discovery is shortest in an unweighted graph; marking on enqueue prevents duplicate work.",
      ),
      seed(
        "dfs-cycle-detection",
        "Graphs & Traversal",
        "A directed dependency graph must reject cycles. Which DFS state distinguishes a back edge?",
        "Track unvisited, active, and complete states and reject an edge to an active node",
        "An active recursion-stack node indicates a cycle; a complete node may be safely reused in a DAG.",
      ),
      seed(
        "dijkstra-negative-edge",
        "Graphs & Traversal",
        "A route graph includes negative edge weights. Why is ordinary Dijkstra unsafe?",
        "Use an algorithm that supports negative weights or reject them through the input contract",
        "Dijkstra assumes settled distances cannot later improve, which negative edges violate. Bellman-Ford or a validated nonnegative graph is appropriate.",
      ),
      seed(
        "union-find-compression",
        "Graphs & Traversal",
        "A connectivity service performs many unions and finds on a large graph. What keeps operations near constant amortized time?",
        "Combine path compression with union by rank or size",
        "These heuristics flatten trees and keep depth small over a sequence of operations, making amortized work almost constant.",
      ),
      seed(
        "top-k-heap",
        "Trees & Heaps",
        "A stream contains millions of values and only the largest 100 are needed. What bounds memory?",
        "Maintain a min-heap of size 100 and replace its root when a larger value arrives",
        "A fixed-size heap uses O(k) memory and O(n log k) time, avoiding a full sort and full retention of the stream.",
      ),
      seed(
        "monotonic-stack",
        "Trees & Heaps",
        "For each array position, find the next greater value to its right in linear time. What structure helps?",
        "Use a monotonic stack and resolve earlier positions when a larger value arrives",
        "Each index is pushed and popped at most once, so the stack finds next-greater values in O(n) time.",
      ),
      seed(
        "dynamic-programming-state",
        "Dynamic Programming",
        "A dynamic program uses a two-dimensional table but each row depends only on the previous row. What optimization is safe?",
        "Keep only the previous and current rows while preserving update order",
        "State compression is valid when discarded states are never needed again; iteration order must preserve dependencies.",
      ),
      seed(
        "interval-merge",
        "Dynamic Programming",
        "A calendar must merge overlapping intervals. What is the simplest reliable first step?",
        "Sort by start time, then extend the current interval when the next start overlaps",
        "Sorting exposes overlaps consecutively. A single pass produces merged ranges in O(n log n) total time.",
      ),
      seed(
        "trie-prefix",
        "Dynamic Programming",
        "A dictionary performs many prefix searches over shared word beginnings. Which structure can reduce repeated scans?",
        "Use a trie with explicit child edges and terminal markers for complete words",
        "A trie shares common prefixes and supports work proportional to the query length, with memory traded for node structure.",
      ),
      seed(
        "amortized-queue",
        "Complexity & Correctness",
        "A queue uses two stacks and occasionally transfers every element. Why can each dequeue still be amortized O(1)?",
        "Each element transfers from the input stack to the output stack at most once",
        "Aggregate analysis charges the transfer once per element across the full sequence, despite an individual dequeue occasionally doing more work.",
      ),
      seed(
        "recursion-depth",
        "Complexity & Correctness",
        "A recursive traversal can reach millions of nodes on a skewed tree. What should the implementation consider?",
        "Use an explicit stack or prove a safe depth bound for the runtime",
        "Recursion depth consumes call-stack space and may overflow. An iterative traversal makes memory and failure behavior explicit.",
      ),
    ],
  },
  {
    skill: JAVASCRIPT,
    distractors: [
      "Use a mutable global to share request-local values",
      "Swallow the rejected promise and return success",
      "Assume the event loop runs every callback in source order",
    ],
    seeds: [
      seed(
        "js-microtask-order",
        "Runtime & Async",
        "A JavaScript log statement runs before a resolved promise callback even though the promise was created first. Why?",
        "Synchronous code completes before the event loop drains the microtask queue",
        "Promise reactions run as microtasks after the current stack finishes, while the surrounding synchronous statement runs immediately.",
      ),
      seed(
        "js-async-map",
        "Runtime & Async",
        "A JavaScript `map(async ...)` result is used as if it were an array of values. What is missing?",
        "Await `Promise.all` over the mapped promises and handle rejection at the operation boundary",
        "An async callback returns a promise for every item. `Promise.all` joins them and gives the caller an explicit failure path.",
      ),
      seed(
        "js-abort-fetch",
        "Runtime & Async",
        "A JavaScript search request becomes irrelevant after the query changes. What should cancel the old work?",
        "Pass an AbortSignal to the request and ignore any result that no longer owns the current query",
        "Cancellation limits wasted network and processing. A request identity guard also protects against APIs that settle after cancellation.",
      ),
      seed(
        "js-closure-loop",
        "Runtime & Async",
        "Callbacks created in a JavaScript loop all report the final index. What fixes the captured value?",
        "Create a per-iteration binding with `let` or pass the current value into a closure",
        "A shared mutable binding is read when the callback runs. A per-iteration binding preserves the intended value.",
      ),
      seed(
        "js-unhandled-rejection",
        "Errors & Data",
        "A JavaScript background task can reject after the caller has returned. What is required?",
        "Attach an explicit rejection handler and report failure through the task's owner",
        "Detached promises otherwise create unhandled rejections and lost errors. Define who owns completion, cancellation, and diagnostics.",
      ),
      seed(
        "js-equality-coercion",
        "Errors & Data",
        "A JavaScript authorization check compares an ID from JSON to a numeric database ID using loose equality. What is safer?",
        "Validate and normalize the identifier type, then compare with strict equality",
        "Loose equality applies coercion that can make distinct representations compare equal. Normalize at the boundary and keep identity checks explicit.",
      ),
      seed(
        "js-prototype-pollution",
        "Errors & Data",
        "A JavaScript object merges untrusted keys and later inherits an unexpected property. What should the merge protect against?",
        "Reject dangerous prototype-related keys or use a safe own-property dictionary",
        "Untrusted keys such as prototype mutation paths can alter object behavior. Validate keys and use data structures with safe ownership semantics.",
      ),
      seed(
        "js-json-undefined",
        "Errors & Data",
        "A JavaScript API serializes an object field set to `undefined`, and the field disappears. What contract should be used?",
        "Represent omission, null, and values deliberately in the API schema before serialization",
        "JSON omits undefined object properties but preserves null. Make the distinction explicit so clients do not infer state from serialization quirks.",
      ),
      seed(
        "js-event-listener-leak",
        "Memory & Performance",
        "A JavaScript single-page app adds a window listener whenever a view opens. What prevents retained views?",
        "Remove the same listener when the view is disposed or its owning effect cleans up",
        "Global listeners retain closures and can duplicate work. Match registration and cleanup across the component or view lifecycle.",
      ),
      seed(
        "js-regex-redos",
        "Memory & Performance",
        "A JavaScript validation regex hangs on a long untrusted string with repeated delimiters. What is the likely issue?",
        "Review nested ambiguous quantifiers for catastrophic backtracking and bound input length",
        "Backtracking can grow exponentially for ambiguous patterns. Simplify the expression, use a linear-time approach, and enforce input limits.",
      ),
      seed(
        "js-date-utc",
        "Modules & Interoperability",
        "A JavaScript date displays a different calendar day across time zones. What should the API specify?",
        "Define whether the value is an instant or a calendar date and serialize that meaning explicitly",
        "Instants and date-only values have different timezone semantics. Use an explicit UTC instant or a date-only representation as required.",
      ),
      seed(
        "js-module-singleton",
        "Modules & Interoperability",
        "A JavaScript server module stores the current user's request data in a top-level variable. What is the risk?",
        "Concurrent requests can share the module instance and expose one request's state to another",
        "Server modules are commonly reused across requests. Keep request state in scoped objects and avoid mutable module-level user data.",
      ),
      seed(
        "js-iterator-exhaustion",
        "Modules & Interoperability",
        "A JavaScript generator returns no values on its second pass. Why?",
        "A generator is a one-shot iterator; create a new iterator when replay is required",
        "Generators retain their execution position and finish after yielding all values. Recreate the generator or materialize bounded data for replay.",
      ),
      seed(
        "js-worker-boundary",
        "Modules & Interoperability",
        "A CPU-heavy JavaScript transform blocks input for several seconds. What keeps the UI responsive?",
        "Move suitable CPU work to a worker and exchange bounded, serializable messages",
        "Workers isolate CPU work from the UI event loop. Keep messages structured and account for transfer and startup overhead.",
      ),
      seed(
        "js-url-encoding",
        "Modules & Interoperability",
        "A JavaScript router builds a query string by concatenating a user search term. What avoids malformed parameters?",
        "Use URLSearchParams to encode key-value data according to URL rules",
        "Correct encoding handles reserved characters and repeated parameters without confusing data with URL syntax.",
      ),
    ],
  },
  {
    skill: DOCKER,
    distractors: [
      "Bake credentials into a build layer and keep the image forever",
      "Run as root and rely on host defaults",
      "Install development packages in the final runtime image",
    ],
    seeds: [
      seed(
        "docker-layer-cache",
        "Images & Builds",
        "A Docker build reinstalls dependencies after every source edit. How can cache reuse improve?",
        "Copy dependency manifests and install packages before copying frequently changing source",
        "Layer cache keys depend on prior inputs. Place stable dependency manifests before application source to avoid reinstalling on every code change.",
      ),
      seed(
        "docker-multistage",
        "Images & Builds",
        "A Docker runtime image contains compilers and test tools used only during build. What reduces its attack surface?",
        "Build in one stage and copy only runtime artifacts and required libraries into a final stage",
        "Multi-stage builds keep build tooling out of the shipped image, reducing size and unnecessary packages.",
      ),
      seed(
        "docker-build-secret",
        "Images & Builds",
        "A Dockerfile passes a package token through an `ARG` and the value appears in image history. What should replace it?",
        "Use a build secret mount and avoid copying the credential into any layer",
        "Build args can be recorded in metadata or layers. Secret mounts provide temporary access without persisting the value in the resulting image.",
      ),
      seed(
        "docker-pin-digest",
        "Images & Builds",
        "A Docker base tag changes upstream and a rebuild unexpectedly uses new contents. What improves reproducibility?",
        "Pin the base image by digest and update it through a reviewed dependency process",
        "Tags can move. A digest identifies exact content while an intentional update process still receives security patches.",
      ),
      seed(
        "docker-nonroot",
        "Runtime & Security",
        "A containerized web process is compromised and runs as root. What least-privilege control helps?",
        "Run the application as a dedicated non-root user with only required filesystem access",
        "A non-root user limits the impact of a process compromise. Pair it with minimal capabilities and narrow writable mounts.",
      ),
      seed(
        "docker-pid1-signals",
        "Runtime & Security",
        "A Docker container takes a long time to stop because the app ignores termination. What should be fixed?",
        "Ensure the application receives SIGTERM, drains work, and exits before the configured grace period",
        "The container's PID 1 and entrypoint affect signal delivery. Handle termination and child processes deliberately for graceful shutdown.",
      ),
      seed(
        "docker-readiness-health",
        "Runtime & Security",
        "A Docker process is running but its dependent service is not ready. What should orchestration use?",
        "Separate process liveness from dependency readiness and gate traffic on a meaningful readiness check",
        "A running process may not be ready to serve. Health semantics should distinguish restart conditions from traffic admission.",
      ),
      seed(
        "docker-readonly-filesystem",
        "Runtime & Security",
        "A container should not persist unexpected filesystem changes. How can it run with a read-only root?",
        "Enable a read-only root and mount only explicit temporary or durable paths writable",
        "A read-only root limits tampering and persistence. Keep application data external and grant narrow write access only where necessary.",
      ),
      seed(
        "docker-resource-limits",
        "Networking & Operations",
        "Several Docker services compete for memory and one host becomes unstable. What should be set?",
        "Set measured resource limits and requests, then observe throttling and out-of-memory events",
        "Resource controls protect neighboring workloads but overly low limits cause failures. Tune from representative usage and monitor enforcement.",
      ),
      seed(
        "docker-dns-service",
        "Networking & Operations",
        "A Docker container tries to connect to another service using its changing container IP. What should it use?",
        "Use the service name on the shared container network and let service discovery resolve it",
        "Container IPs can change after recreation. Network service names provide a stable discovery boundary.",
      ),
      seed(
        "docker-volume-lifecycle",
        "Networking & Operations",
        "A database container loses its data when the container is replaced. What was missing?",
        "Mount a persistent volume and verify its backup and restore lifecycle",
        "Container writable layers are ephemeral. Persistent state needs a separately managed volume and tested recovery plan.",
      ),
      seed(
        "docker-architecture-platform",
        "Networking & Operations",
        "A Docker image built on an ARM laptop fails on an x86 production host. What should CI verify?",
        "Build and test the intended target platform or publish an explicitly tested multi-architecture manifest",
        "Image architecture must match the runtime platform. Cross-build deliberately and test the published manifests, not only the local image.",
      ),
      seed(
        "docker-logging",
        "Delivery & Recovery",
        "A Dockerized process writes logs only to an internal file that disappears with the container. What is preferable?",
        "Write structured logs to stdout and let the platform collect them with retention controls",
        "Container logs should flow to the runtime's collection system. Include useful context while redacting sensitive data and bounding retention.",
      ),
      seed(
        "docker-compose-readiness",
        "Delivery & Recovery",
        "Docker Compose starts an API before its database accepts connections. What should the application do?",
        "Use a health-aware dependency condition where available and retry connection establishment with a bounded policy",
        "Startup order alone does not guarantee readiness. Combine health checks with resilient connection behavior and a clear failure deadline.",
      ),
      seed(
        "docker-rollback-tag",
        "Delivery & Recovery",
        "A deployment updates a mutable `latest` tag and rollback cannot identify the previous image. What should change?",
        "Deploy immutable image digests or unique version tags and retain the prior tested artifact",
        "Immutable identifiers make deployments and rollback reproducible. Keep the exact artifact that passed CI available for recovery.",
      ),
    ],
  },
];

const DEVOPS_CLOUD_SEEDS: readonly ExtensionSeed[] = [
  seed(
    "cloud-cicd-approval",
    "Pipelines & Delivery",
    "A cloud deployment pipeline can change production IAM and compute resources. What control belongs before apply?",
    "Run a reviewed plan with policy checks and a protected approval for production changes",
    "A plan makes intended changes reviewable; policy and approval gates reduce accidental privilege or availability changes.",
  ),
  seed(
    "cloud-terraform-state",
    "Pipelines & Delivery",
    "Two engineers run infrastructure changes against the same cloud state at once. What prevents conflicting applies?",
    "Use a remote state backend with locking and a reviewed single-writer apply process",
    "Remote locking prevents concurrent state mutation and keeps state shared, encrypted, and recoverable.",
  ),
  seed(
    "cloud-immutable-release",
    "Pipelines & Delivery",
    "A cloud release must be repeatable across staging and production. What artifact should be promoted?",
    "Promote the same immutable build artifact and configuration reference through environments",
    "Rebuilding separately can create drift; promote a tested immutable artifact and keep environment configuration explicit.",
  ),
  seed(
    "cloud-canary",
    "Pipelines & Delivery",
    "A new cloud service version has unknown production behavior. How should traffic be shifted?",
    "Use a small canary with health and business guardrails plus an automatic rollback threshold",
    "A canary limits exposure while real traffic validates performance and errors; guardrails should be set before rollout.",
  ),
  seed(
    "cloud-rollback",
    "Pipelines & Delivery",
    "A deployment raises error rates after traffic reaches all cloud instances. What recovery should be ready?",
    "Roll back to the last known-good immutable version and verify service health",
    "Rollback should restore a tested artifact quickly; observe user-facing signals and avoid treating deploy completion as success.",
  ),
  seed(
    "cloud-autoscaling",
    "Capacity & Resilience",
    "A cloud API scales on CPU but latency rises while CPU remains low due to downstream waits. What should scaling use?",
    "Scale or shed load using queue depth, concurrency, and latency signals relevant to the bottleneck",
    "CPU alone misses I/O saturation. Choose signals tied to constrained capacity and set bounds to avoid runaway cost.",
  ),
  seed(
    "cloud-capacity-headroom",
    "Capacity & Resilience",
    "A cloud service regularly reaches its connection limit during traffic peaks. What should be sized first?",
    "Measure peak concurrency across replicas and set pool and database limits as one capacity budget",
    "Per-instance limits multiply across replicas. Model aggregate connections and load-test expected peak and failover capacity.",
  ),
  seed(
    "cloud-multi-zone",
    "Capacity & Resilience",
    "A cloud application must tolerate one availability zone failure. What topology helps?",
    "Distribute stateless instances across zones and verify shared dependencies also survive zone loss",
    "Redundant app instances are insufficient if a single-zone database or network remains critical; test the full failure path.",
  ),
  seed(
    "cloud-backup-restore",
    "Capacity & Resilience",
    "Cloud database backups complete nightly but the recovery objective is four hours. What evidence is needed?",
    "Run restore drills and measure recovery time and point-in-time data loss against the objective",
    "Backup status does not prove recoverability. Test restore procedures and measure actual recovery and data loss.",
  ),
  seed(
    "cloud-region-failover",
    "Capacity & Resilience",
    "A service claims regional disaster recovery but its failover DNS and data replication are untested. What is the next step?",
    "Exercise a controlled regional failover and verify data consistency, routing, and recovery targets",
    "Regional readiness depends on the whole chain: replicated data, deployment, routing, credentials, and tested operational procedures.",
  ),
  seed(
    "cloud-queue-backpressure",
    "Capacity & Resilience",
    "A cloud worker backlog grows faster than autoscaling can add consumers. What should be applied?",
    "Bound admission and define backpressure or load shedding while scaling within safe capacity",
    "Unbounded queues amplify overload. Bound work, alert on age, and choose a clear policy for excess arrivals.",
  ),
  seed(
    "cloud-slo-burn",
    "Observability & Operations",
    "A cloud API breaches its availability objective slowly over several hours. What alert is most actionable?",
    "Alert on sustained error-budget burn and link it to request-level diagnostic signals",
    "Burn-rate alerts track user impact and urgency; traces and service metrics help locate the failing boundary.",
  ),
  seed(
    "cloud-trace-correlation",
    "Observability & Operations",
    "A cloud request crosses several services and logs cannot be joined during an incident. What should be added?",
    "Propagate a trace or correlation ID across service boundaries and record it in structured logs",
    "Consistent correlation links spans and logs while keeping labels bounded and excluding sensitive values.",
  ),
  seed(
    "cloud-metric-cardinality",
    "Observability & Operations",
    "A cloud metrics bill spikes after raw user IDs are added as labels. What is the issue?",
    "Remove high-cardinality identifiers and use bounded dimensions with sampled traces for per-request detail",
    "Unbounded labels multiply time series and can expose identifiers. Keep aggregate metrics finite and use trace sampling for detail.",
  ),
  seed(
    "cloud-alert-fatigue",
    "Observability & Operations",
    "Operators receive alerts for every short-lived cloud CPU spike despite healthy requests. What should change?",
    "Alert on sustained saturation or user-impacting symptoms with a documented response",
    "Actionable alerts represent persistent risk or impact, not every noisy sample; dashboards can retain lower-severity signals.",
  ),
  seed(
    "cloud-iam-least-privilege",
    "Identity & Security",
    "A cloud function needs to read one bucket but has account-wide administrator access. What should be changed?",
    "Grant a scoped role limited to the required bucket actions and resource",
    "Least-privilege policies reduce blast radius. Test the narrow permissions and review them as dependencies change.",
  ),
  seed(
    "cloud-workload-identity",
    "Identity & Security",
    "A cloud workload uses a long-lived access key stored in an environment file. What is safer?",
    "Use workload identity or short-lived credentials issued to the runtime",
    "Short-lived identity reduces secret sprawl and rotation burden; scope the role and audit access.",
  ),
  seed(
    "cloud-secret-rotation",
    "Identity & Security",
    "A cloud database password may have leaked into a build log. What response is appropriate?",
    "Revoke and rotate the credential, audit use, remove exposure, and prevent it entering future logs",
    "Assume exposed credentials are compromised. Rotate first, investigate access, and move secrets to a managed store with redaction.",
  ),
  seed(
    "cloud-network-segmentation",
    "Identity & Security",
    "A cloud database is reachable from every public network. What boundary should restrict it?",
    "Place it in private subnets and allow only required application security groups or identities",
    "Network segmentation limits exposure, but identity and database authorization remain necessary defense layers.",
  ),
  seed(
    "cloud-encryption-key",
    "Identity & Security",
    "A cloud object store contains sensitive records and uses a shared default key with broad access. What should be reviewed?",
    "Use an approved encryption key policy with scoped access, rotation, and audited usage",
    "Encryption at rest only helps when key access is controlled. Scope principals and monitor decrypt operations.",
  ),
  seed(
    "cloud-audit-trail",
    "Identity & Security",
    "A cloud administrator change cannot be attributed during an incident. What should be enabled?",
    "Centralize immutable audit events for identity, control-plane changes, and sensitive data access",
    "A durable audit trail supports attribution and incident response. Restrict its modification and define retention.",
  ),
  seed(
    "cloud-container-image",
    "Containers & Runtime",
    "A cloud cluster pulls a mutable container tag that changed after approval. What ensures artifact integrity?",
    "Pin and verify the image digest produced by the reviewed build",
    "A digest identifies exact image content. Promotion by digest prevents an unreviewed tag change from reaching runtime.",
  ),
  seed(
    "cloud-readiness-probe",
    "Containers & Runtime",
    "A cloud orchestrator restarts a slow-starting service because its liveness probe fails during warm-up. What should be separated?",
    "Use a startup probe or adequate startup window, then distinct liveness and readiness checks",
    "Startup, liveness, and readiness answer different questions; tuning them separately avoids restart loops and premature traffic.",
  ),
  seed(
    "cloud-graceful-shutdown",
    "Containers & Runtime",
    "A cloud deployment drops requests while old instances terminate. What should the service do?",
    "Stop accepting new work, drain in-flight requests, and exit within the platform grace period",
    "Graceful shutdown coordinates load-balancer removal, request draining, and process termination to reduce disruption.",
  ),
  seed(
    "cloud-resource-quota",
    "Containers & Runtime",
    "A cloud namespace allows one workload to consume all cluster memory. What guardrail helps?",
    "Set per-workload requests, limits, and namespace quotas from observed capacity",
    "Requests guide scheduling and limits contain usage; quotas prevent one team from exhausting shared resources.",
  ),
  seed(
    "cloud-dns-ttl",
    "Networking & Edge",
    "A cloud failover changes a service endpoint, but clients keep using the old address. What should be planned?",
    "Set an appropriate DNS TTL and account for resolver and client-side caching during failover",
    "DNS changes are not instantaneous because caches honor TTLs and some clients cache longer; test the complete failover path.",
  ),
  seed(
    "cloud-load-balancer-health",
    "Networking & Edge",
    "A cloud load balancer sends traffic to an instance whose process is up but dependencies are unavailable. What probe should gate traffic?",
    "Use a readiness check that reflects ability to serve safely without making the probe itself fragile",
    "Readiness controls traffic admission, while liveness controls restart; dependency checks must have bounded timeouts.",
  ),
  seed(
    "cloud-egress-control",
    "Networking & Edge",
    "A cloud workload can make outbound connections to any destination, creating data-exfiltration risk. What can reduce exposure?",
    "Restrict egress to required destinations through policy and monitor denied or unusual flows",
    "Egress controls limit unintended communication; maintain an explicit dependency inventory and avoid broad bypass rules.",
  ),
  seed(
    "cloud-cost-budget",
    "Cost & Governance",
    "A cloud development environment runs oversized instances overnight without users. What balanced control helps?",
    "Use schedules or scale-to-zero with ownership tags and budget alerts while preserving needed data",
    "Lifecycle policies reduce idle spend, while ownership and budgets make costs attributable without deleting required state.",
  ),
  seed(
    "cloud-policy-drift",
    "Identity & Security",
    "A cloud resource is changed manually after infrastructure was deployed from code. What prevents drift from becoming invisible?",
    "Detect configuration drift and reconcile it through reviewed infrastructure changes",
    "Drift detection keeps the declared configuration trustworthy; review and reconcile changes instead of silently accepting console edits.",
  ),
];

const CLOUD_EXTENSION_PACK: ExtensionPack = {
  skill: DEVOPS_CLOUD,
  distractors: [
    "Increase instance size without a metric, budget, or scaling limit",
    "Grant broad administrator permissions to remove permission errors",
    "Treat a successful deploy as proof of health without telemetry",
  ],
  seeds: DEVOPS_CLOUD_SEEDS,
};

function makeExtensionQuestions(pack: ExtensionPack): VerificationBankQuestion[] {
  return pack.seeds.map(([id, domain, prompt, answer, explanation], index) => {
    const correctIndex = (index + 1) % 4;
    const distractors = [...pack.distractors];
    const options = Array.from({ length: 4 }, (_, optionIndex) => {
      if (optionIndex === correctIndex) return answer;
      return distractors.splice((index + optionIndex) % distractors.length, 1)[0]!;
    });
    const type: VerificationQuestionType[] = [
      "code-trace",
      "bug-diagnosis",
      "architecture-tradeoff",
    ];
    return question({
      id: `${pack.skill.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${id}`,
      skill: pack.skill,
      domain,
      difficulty: index % 5 === 0 ? "senior-bar" : index % 2 === 0 ? "advanced" : "intermediate",
      type: type[index % type.length],
      prompt,
      options,
      correctIndex,
      explanation,
    });
  });
}

const CUSTOM_SKILL_SCENARIOS: readonly ExtensionSeed[] = [
  seed(
    "input-contract",
    "Inputs & Contracts",
    "A production {skill} workflow receives an unexpected input shape. Where should the contract be enforced?",
    "Validate and normalize the input at the trust boundary before business logic",
    "Boundary validation keeps assumptions explicit and prevents malformed values from reaching persistence or downstream operations.",
  ),
  seed(
    "null-boundary",
    "Inputs & Contracts",
    "A {skill} operation fails only when an optional value is absent. What should be checked first?",
    "Define the absent-value semantics and cover them with an explicit boundary case",
    "Optional data needs a deliberate default, rejection, or propagation rule; implicit coercion hides bugs.",
  ),
  seed(
    "invalid-combination",
    "Inputs & Contracts",
    "A {skill} request contains individually valid fields that conflict with each other. What is safest?",
    "Validate cross-field invariants together before applying side effects",
    "Field-level checks do not guarantee a valid combined state. Enforce invariants atomically before mutation.",
  ),
  seed(
    "reproduction",
    "Debugging & Failure",
    "An intermittent {skill} failure cannot be reproduced from a vague error report. What is the next step?",
    "Capture a minimal failing input, relevant version, and boundary conditions without sensitive data",
    "A safe minimal reproduction narrows the cause and supports a regression test without exposing private information.",
  ),
  seed(
    "error-ownership",
    "Debugging & Failure",
    "A {skill} dependency fails and the caller reports success. What should the contract do?",
    "Preserve the failure signal and let the owning layer communicate a truthful outcome",
    "Hiding errors creates success-shaped failures. Keep failure handling explicit and observable at the correct ownership boundary.",
  ),
  seed(
    "resource-lifecycle",
    "Debugging & Failure",
    "A long-running {skill} worker gradually holds more resources after each job. What should be inspected?",
    "Trace resource acquisition and cleanup across success, failure, and cancellation paths",
    "Leaks often occur when cleanup is skipped on exceptional paths. Make ownership and release behavior explicit.",
  ),
  seed(
    "idempotency",
    "Reliability & Retry",
    "A {skill} operation times out after a side effect may have completed. What makes a retry safe?",
    "Use a stable idempotency key with a bounded retry and deadline policy",
    "Timeout does not prove that the side effect failed. Stable deduplication and bounded retries prevent duplicate work.",
  ),
  seed(
    "partial-failure",
    "Reliability & Retry",
    "A multi-step {skill} workflow partially completes before one dependency fails. What should be designed?",
    "Define compensating action or resumable state for each completed step",
    "Distributed workflows cannot assume a global rollback. Make partial completion visible and recovery deliberate.",
  ),
  seed(
    "concurrency",
    "State & Concurrency",
    "Two {skill} workers update the same record based on a stale read. What prevents lost updates?",
    "Use a version check or atomic conditional update and handle conflicts explicitly",
    "Optimistic concurrency detects stale writes; the caller can then reload, merge, or retry safely.",
  ),
  seed(
    "ownership",
    "State & Concurrency",
    "A {skill} component stores request-specific state in a shared singleton. What risk follows?",
    "Move the state into a request-scoped owner and pass it through explicit dependencies",
    "Shared mutable state can cross requests or users. Scope state to its owner and lifetime.",
  ),
  seed(
    "bounded-work",
    "Performance & Capacity",
    "A {skill} queue grows continuously during a traffic spike. What is the first safety control?",
    "Bound the queue and define backpressure or load shedding before capacity is exhausted",
    "Unbounded queues turn overload into memory use and long latency. Make admission policy explicit.",
  ),
  seed(
    "profile-hot-path",
    "Performance & Capacity",
    "A {skill} operation is too slow, but the expensive stage is unknown. What should be done before optimizing?",
    "Profile representative workloads and measure the actual bottleneck and tail latency",
    "Measurement identifies the constrained stage; premature optimization can increase complexity without improving user impact.",
  ),
  seed(
    "cache-freshness",
    "Data & Architecture",
    "A cache speeds up {skill} reads but users see stale values after updates. What should be defined?",
    "Set a freshness bound and implement invalidation or versioning that meets it",
    "Cache behavior needs an explicit consistency contract and measurements of observed staleness.",
  ),
  seed(
    "schema-evolution",
    "Data & Architecture",
    "A {skill} data contract must change while old and new consumers overlap. What rollout is safer?",
    "Introduce a compatible version, migrate consumers gradually, then retire the old shape",
    "Compatibility windows avoid synchronized deployments and provide a measured rollback path.",
  ),
  seed(
    "architecture-boundary",
    "Data & Architecture",
    "A {skill} module is hard to test because it owns I/O, policy, and formatting together. What refactor improves it?",
    "Separate the decision logic from adapters and inject the external boundary",
    "Clear boundaries make policy testable without live infrastructure and keep I/O lifecycle explicit.",
  ),
  seed(
    "authorization",
    "Security & Operations",
    "A {skill} request includes a user or tenant ID supplied by the client. What is required?",
    "Derive the actor from authentication and authorize access to the resource server-side",
    "Client-provided identifiers are not proof of ownership. Enforce authorization at every sensitive boundary.",
  ),
  seed(
    "secret-handling",
    "Security & Operations",
    "A {skill} debug log can include credentials or personal data. What should change?",
    "Redact sensitive fields and keep secrets out of logs, traces, and error messages",
    "Operational visibility must not leak secrets; use structured allowlisted fields and verify redaction paths.",
  ),
  seed(
    "observability",
    "Security & Operations",
    "A production {skill} incident spans several services but logs cannot be correlated. What should be added?",
    "Propagate a correlation or trace ID and record bounded structured events",
    "Correlated traces and logs reveal the failing boundary while avoiding sensitive and high-cardinality labels.",
  ),
  seed(
    "regression-coverage",
    "Testing & Change Safety",
    "A {skill} fix passes a single happy-path test. What coverage should accompany it?",
    "Add representative boundary and failure cases that would fail before the fix",
    "Regression tests should encode the observed behavior and important adjacent boundaries, not only repeat the implementation.",
  ),
  seed(
    "integration-contract",
    "Testing & Change Safety",
    "A {skill} component passes unit tests but breaks against its real dependency. What test adds signal?",
    "Add a focused contract or integration test at the external boundary",
    "Boundary tests catch serialization, protocol, and dependency assumptions that isolated unit tests cannot observe.",
  ),
  seed(
    "dependency-upgrade",
    "Testing & Change Safety",
    "A new {skill} dependency version changes behavior in a minor release. What process reduces risk?",
    "Pin or constrain versions, review release notes, and test the upgrade against critical contracts",
    "Dependency changes are production changes; repeatable versions and focused compatibility checks make them reviewable.",
  ),
  seed(
    "safe-rollout",
    "Deployment & Recovery",
    "A {skill} change affects a high-impact path. How can its release risk be limited?",
    "Use a staged rollout with health guardrails and a tested rollback path",
    "Small exposure and predefined rollback criteria limit impact while production signals validate assumptions.",
  ),
  seed(
    "data-migration",
    "Deployment & Recovery",
    "A {skill} migration could take longer than the deployment window. What approach helps?",
    "Make the migration resumable, observable, and compatible with both old and new readers",
    "Resumable work avoids all-or-nothing deployment assumptions and supports safe mixed-version operation.",
  ),
  seed(
    "availability-failure",
    "Deployment & Recovery",
    "A {skill} dependency becomes unavailable but requests keep waiting. What should be bounded?",
    "Set a timeout, define a fallback or explicit error, and cap concurrent in-flight work",
    "Deadlines and bulkheads protect service capacity; fallbacks must preserve the operation's correctness contract.",
  ),
  seed(
    "consistency",
    "Data & Architecture",
    "A {skill} workflow updates two stores that may temporarily disagree. What should the design state?",
    "Define the source of truth, consistency window, and reconciliation behavior",
    "Explicit consistency semantics help consumers understand stale data and give operators a repair path.",
  ),
  seed(
    "determinism",
    "Data & Architecture",
    "The same {skill} input produces different outputs across runs unexpectedly. What should be isolated?",
    "Identify hidden state, time, randomness, and ordering dependencies, then make them explicit",
    "Determinism makes failures reproducible; inject clocks or seeds and define stable ordering when it matters.",
  ),
  seed(
    "compatibility",
    "Data & Architecture",
    "A {skill} client and server are deployed at different times. What protects the integration?",
    "Keep the contract backward-compatible or negotiate an explicit supported version",
    "Independent deployments require compatibility guarantees and a deprecation policy rather than synchronized releases.",
  ),
  seed(
    "capacity-test",
    "Performance & Capacity",
    "A {skill} system meets average load but fails during brief bursts. Which test is missing?",
    "Load-test realistic bursts and recovery while measuring queue age and tail latency",
    "Burst and soak tests expose saturation and recovery behavior hidden by average throughput.",
  ),
  seed(
    "post-incident",
    "Security & Operations",
    "A {skill} incident repeats because the fix was undocumented and unowned. What completes the response?",
    "Record the root cause, corrective action owner, verification signal, and follow-up date",
    "A useful incident review turns findings into owned changes and measurable prevention rather than blame or a one-time patch.",
  ),
  seed(
    "configuration-drift",
    "Deployment & Recovery",
    "A production {skill} environment differs from its reviewed configuration. How should the drift be handled?",
    "Compare live and declared state, review the intended correction, and reconcile through the normal delivery path",
    "Unreviewed drift makes deployments unpredictable. Reconciliation restores a known state while preserving a reviewable change history.",
  ),
];

function makeCustomSkillQuestions(skillName: string): VerificationBankQuestion[] {
  const safeName = skillName.trim() || "Technical skill";
  const slug = safeName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const distractors = [
    `Assume every ${safeName} caller is correct and skip runtime checks`,
    `Retry ${safeName} work without a deadline or duplicate protection`,
    `Suppress the ${safeName} failure and return a success-shaped default`,
  ];
  return CUSTOM_SKILL_SCENARIOS.map(([id, domain, prompt, answer, explanation], index) => {
    const correctIndex = index % 4;
    let distractorIndex = 0;
    const options = Array.from({ length: 4 }, (_, optionIndex) =>
      optionIndex === correctIndex
        ? answer.replaceAll("{skill}", safeName)
        : distractors[distractorIndex++]!,
    );
    const type: VerificationQuestionType[] = [
      "code-trace",
      "bug-diagnosis",
      "architecture-tradeoff",
    ];
    return question({
      id: `custom-${slug}-${id}`,
      skill: safeName,
      domain,
      difficulty: index % 5 === 0 ? "senior-bar" : index % 2 === 0 ? "advanced" : "intermediate",
      type: type[index % type.length],
      prompt: prompt.replaceAll("{skill}", safeName),
      options,
      correctIndex,
      explanation: explanation.replaceAll("{skill}", safeName),
    });
  });
}

const EXTENDED_QUESTION_BANK = EXTENSION_PACKS.flatMap(makeExtensionQuestions);
const DEVOPS_CLOUD_QUESTION_BANK = makeExtensionQuestions(CLOUD_EXTENSION_PACK);

export const VERIFICATION_QUESTION_BANK: readonly VerificationBankQuestion[] = [
  ...CURATED_VERIFICATION_QUESTION_BANK,
  ...EXTENDED_QUESTION_BANK,
  ...DEVOPS_CLOUD_QUESTION_BANK,
];

export function resolveVerificationQuestionSkill(skillName: string): string | null {
  const normalized = skillName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (/\bpython\b|\bfastapi\b|\bflask\b/.test(normalized)) return PYTHON;
  if (/\b(machine learning|ml|data science|modeling)\b/.test(normalized)) return ML;
  if (/\b(sql|postgres|postgresql|mysql|database)\b/.test(normalized)) return SQL;
  if (/\b(typescript|react|frontend|nextjs|next js)\b/.test(normalized)) return TS_REACT;
  if (/\b(system design|api|apis|distributed systems|backend architecture)\b/.test(normalized)) {
    return SYSTEM_DESIGN;
  }
  if (/\b(data structures|algorithms|algorithm|leetcode)\b/.test(normalized)) {
    return DATA_STRUCTURES;
  }
  if (
    /\b(devops|cloud|kubernetes|k8s|aws|azure|gcp|terraform|infrastructure as code|ci cd)\b/.test(
      normalized,
    )
  ) {
    return DEVOPS_CLOUD;
  }
  if (/\b(docker|container|containers)\b/.test(normalized)) return DOCKER;
  if (/\b(javascript|ecmascript|node js|nodejs)\b/.test(normalized)) return JAVASCRIPT;
  return null;
}

export type VerificationQuestionSamplingOptions = {
  questionCount?: number;
  recentQuestionIds?: readonly string[];
  random?: () => number;
};

export function shuffleVerificationQuestionOptions(
  item: VerificationBankQuestion,
  random: () => number = Math.random,
): VerificationBankQuestion {
  const indexedOptions = item.options.map((label, index) => ({ label, index }));
  const optionsInNewOrder = shuffled(indexedOptions, random);
  return {
    ...item,
    options: optionsInNewOrder.map(({ label }) => label),
    correctIndex: optionsInNewOrder.findIndex(({ index }) => index === item.correctIndex),
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.min(index, Math.max(0, Math.floor(random() * (index + 1))));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

export function sampleStratifiedVerificationQuestions(
  skillName: string,
  options: VerificationQuestionSamplingOptions = {},
): VerificationBankQuestion[] {
  const resolvedSkill = resolveVerificationQuestionSkill(skillName);
  const bank = resolvedSkill
    ? VERIFICATION_QUESTION_BANK.filter((item) => item.skill === resolvedSkill)
    : makeCustomSkillQuestions(skillName);
  if (!bank.length) return [];

  const random = options.random ?? Math.random;
  const questionCount = Math.min(bank.length, Math.max(1, Math.floor(options.questionCount ?? 5)));
  const recent = new Set(options.recentQuestionIds ?? []);
  const freshBank = bank.filter((item) => !recent.has(item.id));
  const candidates = freshBank.length > 0 ? freshBank : bank;
  const availableQuestionCount = Math.min(questionCount, candidates.length);
  const domains = shuffled([...new Set(candidates.map((item) => item.domain))], random);
  const selected: VerificationBankQuestion[] = [];

  for (const domain of domains) {
    if (selected.length >= availableQuestionCount) break;
    const domainQuestion = shuffled(
      candidates.filter((item) => item.domain === domain && !selected.includes(item)),
      random,
    )[0];
    if (domainQuestion) selected.push(domainQuestion);
  }

  if (selected.length < availableQuestionCount) {
    const remaining = shuffled(
      candidates.filter((item) => !selected.some((picked) => picked.id === item.id)),
      random,
    );
    selected.push(...remaining.slice(0, availableQuestionCount - selected.length));
  }

  return shuffled(selected, random).map((item) => shuffleVerificationQuestionOptions(item, random));
}
