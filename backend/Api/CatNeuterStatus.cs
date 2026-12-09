public static class CatNeuterStatus
{
    public const string Neutered = "neutered";
    public const string Unneutered = "unneutered";
    public const string Unknown = "unknown";

    public const string CheckConstraint = $"\"NeuterStatus\" IN ('{Neutered}', '{Unneutered}', '{Unknown}')";

    public static bool IsValid(string? status) => status is Neutered or Unneutered or Unknown;
}
