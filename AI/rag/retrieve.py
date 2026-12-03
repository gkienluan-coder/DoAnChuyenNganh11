
from pathlib import Path

import chromadb
from sentence_transformers import SentenceTransformer

BASE_DIR = Path(__file__).parent
DB_DIR = BASE_DIR / "vectorstore"

MODEL_NAME = (
    "sentence-transformers/"
    "paraphrase-multilingual-MiniLM-L12-v2"
)


def main():
    print("Dang tai mo hinh embedding...")
    model = SentenceTransformer(MODEL_NAME)

    client = chromadb.PersistentClient(
        path=str(DB_DIR)
    )

    collection = client.get_collection(
        "finance_knowledge"
    )

    print("RAG da san sang!")
    print("Nhap 'exit' de thoat.")

    while True:
        question = input("\nCau hoi cua ban: ").strip()

        if question.lower() == "exit":
            break

        if not question:
            continue

        query_embedding = model.encode(
            [question],
            normalize_embeddings=True
        ).tolist()

        results = collection.query(
            query_embeddings=query_embedding,
            n_results=min(3, collection.count())
        )

        print("\n--- Tai lieu tim duoc ---")

        for i, document in enumerate(
            results["documents"][0]
        ):
            metadata = results["metadatas"][0][i]

            print(f"\nDoan {i + 1}:")
            print(document)
            print(f"Nguon: {metadata['source']}")


if __name__ == "__main__":
    main()