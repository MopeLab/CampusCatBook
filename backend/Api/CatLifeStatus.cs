public static class CatLifeStatus
{
    public const string Healthy = "healthy";
    public const string Hospitalized = "hospitalized";
    public const string Missing = "missing";
    public const string Adopted = "adopted";
    public const string Deceased = "deceased";

    public const string CheckConstraint = $"\"LifeStatus\" IN ('{Healthy}', '{Hospitalized}', '{Missing}', '{Adopted}', '{Deceased}')";

    public static bool IsValid(string status) => status is Healthy or Hospitalized or Missing or Adopted or Deceased;

    public static string[]? ForGroup(string group) => group switch
    {
        "on-campus" => [Healthy],
        "graduated" => [Adopted],
        "on-leave" => [Hospitalized, Missing],
        "memorial" => [Deceased],
        _ => null
    };
}
