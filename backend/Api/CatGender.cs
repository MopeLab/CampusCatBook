public static class CatGender
{
    public const string Male = "male";
    public const string Female = "female";
    public const string Unknown = "unknown";

    public const string CheckConstraint = $"\"Gender\" IN ('{Male}', '{Female}', '{Unknown}')";

    public static bool IsValid(string? value) => value is null or Male or Female or Unknown;
}
