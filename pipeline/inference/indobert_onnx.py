import time
import numpy as np
import onnxruntime as ort
from scipy.special import softmax
from transformers import AutoTokenizer

class IndoBERTSentimentONNX:
    def __init__(self, model_dir: str = "ml_training/models/indobert_onnx_int8"):
        self.tokenizer = AutoTokenizer.from_pretrained(model_dir)
        
        sess_options = ort.SessionOptions()
        sess_options.intra_op_num_threads = 2
        sess_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        
        self.session = ort.InferenceSession(
            f"{model_dir}/model_quantized.onnx",
            sess_options=sess_options,
            providers=["CPUExecutionProvider"]
        )
        # Pemetaan indeks output [0, 1, 2] -> label database [-1, 0, 1]
        self.idx_to_label = {0: -1, 1: 0, 2: 1}

    def predict_batch(self, texts: list[str], batch_size: int = 32) -> list[dict]:
        results = []
        for i in range(0, len(texts), batch_size):
            batch_texts = texts[i:i + batch_size]
            t0 = time.perf_counter()

            encoded = self.tokenizer(
                batch_texts,
                padding=True,
                truncation=True,
                max_length=128,
                return_tensors="np"
            )

            ort_inputs = {
                "input_ids": encoded["input_ids"].astype(np.int64),
                "attention_mask": encoded["attention_mask"].astype(np.int64),
                "token_type_ids": encoded["token_type_ids"].astype(np.int64),
            }

            logits = self.session.run(["logits"], ort_inputs)[0]
            probs = softmax(logits, axis=-1)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            per_item_ms = elapsed_ms / len(batch_texts)

            for p in probs:
                pred_idx = int(np.argmax(p))
                prob_neg, prob_neu, prob_pos = float(p[0]), float(p[1]), float(p[2])
                # Skor kontinyu dalam rentang [-1.0, +1.0]
                sentiment_score = prob_pos - prob_neg

                results.append({
                    "sentiment_label": self.idx_to_label[pred_idx],
                    "prob_neg": round(prob_neg, 6),
                    "prob_neu": round(prob_neu, 6),
                    "prob_pos": round(prob_pos, 6),
                    "sentiment_score": round(sentiment_score, 6),
                    "inference_latency_ms": round(per_item_ms, 3),
                })
        return results